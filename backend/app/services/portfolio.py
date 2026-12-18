from datetime import date, timedelta
from decimal import Decimal
import logging

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.models import Account, Asset, CashLedgerEntry, Holding, PortfolioSnapshot, PositionDailySnapshot
from app.services.price_provider import get_current_price
from app.services.bonds import calculate_accrued_interest, calculate_ytm, get_applicable_rate_for_date
from app.services.quant import compute_portfolio_risk, returns_from_values
from app.schemas import (
    AllAssetsPnlPoint,
    BondDetailResponse,
    DailyPnlPoint,
    HoldingDetailResponse,
    HoldingPriceHistoryPoint,
    HoldingPriceHistoryResponse,
    HoldingSingleDetailResponse,
    PortfolioSummaryResponse,
)

logger = logging.getLogger(__name__)

BOND_INSTRUMENT_TYPES = {"bond", "government_bond", "titolo_di_stato"}
INVESTMENT_INFLOW_TYPES = {
    "coupon",
    "bond_bonus",
    "bond_redemption",
    "dividend",
    "asset_sale",
}


def is_bond_instrument(instrument_type: str | None) -> bool:
    """Return True for every instrument type valued on a 100-nominal basis."""
    return (instrument_type or "").strip().lower() in BOND_INSTRUMENT_TYPES


def _resolve_current_price(holding: Holding) -> Decimal:
    fetched_price = get_current_price(holding.asset.symbol, holding.asset.exchange)
    if fetched_price is not None and fetched_price > Decimal("0"):
        return fetched_price
    return holding.avg_cost


def _weighted_average(
    pairs: list[tuple[Decimal | None, Decimal]]
) -> Decimal | None:
    """Weighted average ignoring entries whose value is None."""
    usable = [(value, weight) for value, weight in pairs if value is not None]
    total_weight = sum((weight for _, weight in usable), Decimal("0"))
    if not usable or total_weight == 0:
        return None
    return sum((value * weight for value, weight in usable), Decimal("0")) / total_weight


def _build_holding_detail(holding: Holding, today: date) -> HoldingDetailResponse:
    """Value a single holding (tranche) at today's price."""
    current_price = _resolve_current_price(holding)
    qty = holding.quantity
    is_bond = is_bond_instrument(holding.asset.instrument_type)

    if is_bond:
        accrued = (
            calculate_accrued_interest(holding.asset.bond_detail, today, nominal=Decimal("100"))
            if holding.asset.bond_detail
            else Decimal("0")
        )
        dirty_price = current_price + accrued
        mkt_val = (qty * dirty_price) / Decimal("100")
        acc_in = holding.accrued_interest_in or Decimal("0")
        cost_basis = (qty * (holding.avg_cost + acc_in)) / Decimal("100") + (holding.fee_in or Decimal("0"))
        ytm_g = (
            calculate_ytm(current_price, holding.asset.bond_detail, today, eligible_for_bonus=holding.eligible_for_bonus, is_net=False)
            if holding.asset.bond_detail
            else None
        )
        ytm_n = (
            calculate_ytm(current_price, holding.asset.bond_detail, today, eligible_for_bonus=holding.eligible_for_bonus, is_net=True)
            if holding.asset.bond_detail
            else None
        )
    else:
        accrued = None
        dirty_price = None
        ytm_g = None
        ytm_n = None
        mkt_val = current_price * qty
        cost_basis = holding.avg_cost * qty

    ret_val = mkt_val - cost_basis
    ret_pct = (ret_val / cost_basis * Decimal("100")) if cost_basis != 0 else Decimal("0")

    if holding.exit_date:
        hold_duration_days = (holding.exit_date - holding.entry_date).days
    else:
        hold_duration_days = (today - holding.entry_date).days

    return HoldingDetailResponse(
        id=holding.id,
        account_id=holding.account_id,
        asset_id=holding.asset_id,
        asset_symbol=holding.asset.symbol,
        asset_name=holding.asset.name,
        instrument_type=holding.asset.instrument_type,
        asset_currency=holding.asset.currency,
        quantity=qty,
        avg_cost=holding.avg_cost,
        entry_date=holding.entry_date,
        exit_date=holding.exit_date,
        hold_duration_days=hold_duration_days,
        current_price=current_price,
        market_value=mkt_val,
        return_value=ret_val,
        return_pct=ret_pct,
        accrued_interest_in=holding.accrued_interest_in or Decimal("0"),
        eligible_for_bonus=holding.eligible_for_bonus,
        accrued_interest=accrued,
        dirty_price=dirty_price,
        ytm_gross=ytm_g,
        ytm_net=ytm_n,
        fee_in=holding.fee_in or Decimal("0"),
        closed_at=holding.closed_at,
    )


def _load_holding_group(db: Session, user_id: int, holding: Holding) -> list[Holding]:
    """Load every tranche of the same asset in the same account, oldest first."""
    query = (
        select(Holding)
        .options(joinedload(Holding.asset).joinedload(Asset.bond_detail))
        .options(joinedload(Holding.account))
        .where(
            Holding.user_id == user_id,
            Holding.account_id == holding.account_id,
            Holding.asset_id == holding.asset_id,
        )
        .order_by(Holding.entry_date.asc(), Holding.id.asc())
    )
    return list(db.execute(query).scalars().all())


def get_holding_details(
    db: Session, user_id: int, account_id: int | None = None
) -> list[HoldingDetailResponse]:
    query = (
        select(Holding)
        .options(joinedload(Holding.asset).joinedload(Asset.bond_detail))
        .options(joinedload(Holding.account))
        .where(Holding.user_id == user_id, Holding.quantity > 0)
    )
    if account_id is not None:
        query = query.where(Holding.account_id == account_id)

    holdings = db.execute(query).scalars().all()
    today = date.today()
    results: list[HoldingDetailResponse] = []

    for h in holdings:
        results.append(_build_holding_detail(h, today))

    return results

def _build_single_holding_detail(
    h: Holding, today: date
) -> HoldingSingleDetailResponse:
    current_price = _resolve_current_price(h)
    qty = h.quantity
    is_bond = is_bond_instrument(h.asset.instrument_type)

    bond_detail_schema = None
    if is_bond and h.asset.bond_detail:
        bd = h.asset.bond_detail
        bond_detail_schema = BondDetailResponse.model_validate(bd)
        accrued = calculate_accrued_interest(bd, today, nominal=Decimal("100"))
        dirty_price = current_price + accrued
        mkt_val = (qty * dirty_price) / Decimal("100")
        acc_in = h.accrued_interest_in or Decimal("0")
        cost_basis = (qty * (h.avg_cost + acc_in)) / Decimal("100") + (h.fee_in or Decimal("0"))
        ytm_g = calculate_ytm(current_price, bd, today, eligible_for_bonus=h.eligible_for_bonus, is_net=False)
        ytm_n = calculate_ytm(current_price, bd, today, eligible_for_bonus=h.eligible_for_bonus, is_net=True)
        nominal_yield = get_applicable_rate_for_date(bd, today)
        current_yield = (nominal_yield / current_price * Decimal("100")) if current_price > Decimal("0") else None

        tax_factor = Decimal("1") - (bd.tax_rate / Decimal("100"))
        nominal_net = nominal_yield * tax_factor
        yield_spread = (ytm_n - nominal_net) if ytm_n is not None else None
        price_spread = current_price - Decimal("100.00")
        remaining_days = (bd.maturity_date - today).days if bd.maturity_date else None
    else:
        accrued = None
        dirty_price = None
        ytm_g = None
        ytm_n = None
        nominal_yield = None
        current_yield = None
        yield_spread = None
        mkt_val = current_price * qty
        cost_basis = h.avg_cost * qty + (h.fee_in or Decimal("0"))
        price_spread = current_price - h.avg_cost
        remaining_days = (h.exit_date - today).days if h.exit_date else None

    ret_val = mkt_val - cost_basis
    ret_pct = (ret_val / cost_basis * Decimal("100")) if cost_basis != Decimal("0") else Decimal("0")

    if h.exit_date:
        hold_duration_days = (h.exit_date - h.entry_date).days
    else:
        hold_duration_days = (today - h.entry_date).days

    acc_name = h.account.name if h.account else f"Account {h.account_id}"

    return HoldingSingleDetailResponse(
        id=h.id,
        account_id=h.account_id,
        account_name=acc_name,
        asset_id=h.asset_id,
        asset_symbol=h.asset.symbol,
        asset_name=h.asset.name,
        isin=h.asset.isin,
        instrument_type=h.asset.instrument_type,
        exchange=h.asset.exchange,
        asset_currency=h.asset.currency,
        quantity=qty,
        avg_cost=h.avg_cost,
        entry_date=h.entry_date,
        exit_date=h.exit_date,
        hold_duration_days=hold_duration_days,
        remaining_days=remaining_days,
        accrued_interest_in=h.accrued_interest_in or Decimal("0"),
        eligible_for_bonus=h.eligible_for_bonus,
        current_price=current_price,
        cost_basis=cost_basis,
        market_value=mkt_val,
        return_value=ret_val,
        return_pct=ret_pct,
        accrued_interest=accrued,
        dirty_price=dirty_price,
        ytm_gross=ytm_g,
        ytm_net=ytm_n,
        nominal_yield=nominal_yield,
        current_yield=current_yield,
        yield_spread=yield_spread,
        price_spread=price_spread,
        bond_detail=bond_detail_schema,
        tranche_count=1,
        all_eligible_for_bonus=h.eligible_for_bonus,
        has_eligible_for_bonus=h.eligible_for_bonus,
        tranches=[],
        fee_in=h.fee_in or Decimal("0"),
        closed_at=h.closed_at,
    )


def _build_aggregate_holding_detail(
    group: list[Holding], primary: Holding, today: date
) -> HoldingSingleDetailResponse:
    """Aggregate every tranche of the same asset/account into one position."""
    tranches = [_build_holding_detail(h, today) for h in group]
    total_qty = sum((t.quantity for t in tranches), Decimal("0"))
    total_market_value = sum((t.market_value for t in tranches), Decimal("0"))
    total_cost_basis = sum(
        (t.market_value - t.return_value for t in tranches), Decimal("0")
    )
    total_return = total_market_value - total_cost_basis
    return_pct = (
        (total_return / total_cost_basis * Decimal("100"))
        if total_cost_basis != 0
        else Decimal("0")
    )

    avg_cost = _weighted_average([(t.avg_cost, t.quantity) for t in tranches]) or Decimal("0")
    current_price = (
        _weighted_average([(t.current_price, t.quantity) for t in tranches])
        or Decimal("0")
    )
    accrued_interest_in = (
        _weighted_average([(t.accrued_interest_in, t.quantity) for t in tranches])
        or Decimal("0")
    )
    accrued_interest = _weighted_average(
        [(t.accrued_interest, t.quantity) for t in tranches]
    )
    dirty_price = _weighted_average(
        [(t.dirty_price, t.quantity) for t in tranches]
    )
    # YTM is weighted by market value, consistently with get_bond_metrics.
    ytm_gross = _weighted_average(
        [(t.ytm_gross, t.market_value) for t in tranches]
    )
    ytm_net = _weighted_average([(t.ytm_net, t.market_value) for t in tranches])

    entry_date = min(t.entry_date for t in tranches)
    exit_dates = [t.exit_date for t in tranches if t.exit_date]
    exit_date = max(exit_dates) if exit_dates else None
    hold_duration_days = (today - entry_date).days

    is_bond = is_bond_instrument(primary.asset.instrument_type)
    bond_detail_schema = None
    nominal_yield = None
    current_yield = None
    yield_spread = None
    if is_bond and primary.asset.bond_detail:
        bd = primary.asset.bond_detail
        bond_detail_schema = BondDetailResponse.model_validate(bd)
        nominal_yield = get_applicable_rate_for_date(bd, today)
        current_yield = (
            (nominal_yield / current_price * Decimal("100"))
            if current_price > Decimal("0")
            else None
        )
        tax_factor = Decimal("1") - (bd.tax_rate / Decimal("100"))
        nominal_net = nominal_yield * tax_factor
        yield_spread = (ytm_net - nominal_net) if ytm_net is not None else None
        price_spread = current_price - Decimal("100.00")
        remaining_days = (bd.maturity_date - today).days if bd.maturity_date else None
    else:
        price_spread = current_price - avg_cost
        remaining_days = (exit_date - today).days if exit_date else None

    all_eligible = all(t.eligible_for_bonus for t in tranches)
    has_eligible = any(t.eligible_for_bonus for t in tranches)
    acc_name = primary.account.name if primary.account else f"Account {primary.account_id}"

    return HoldingSingleDetailResponse(
        id=primary.id,
        account_id=primary.account_id,
        account_name=acc_name,
        asset_id=primary.asset_id,
        asset_symbol=primary.asset.symbol,
        asset_name=primary.asset.name,
        isin=primary.asset.isin,
        instrument_type=primary.asset.instrument_type,
        exchange=primary.asset.exchange,
        asset_currency=primary.asset.currency,
        quantity=total_qty,
        avg_cost=avg_cost,
        entry_date=entry_date,
        exit_date=exit_date,
        hold_duration_days=hold_duration_days,
        remaining_days=remaining_days,
        accrued_interest_in=accrued_interest_in,
        eligible_for_bonus=all_eligible,
        current_price=current_price,
        cost_basis=total_cost_basis,
        market_value=total_market_value,
        return_value=total_return,
        return_pct=return_pct,
        accrued_interest=accrued_interest,
        dirty_price=dirty_price,
        ytm_gross=ytm_gross,
        ytm_net=ytm_net,
        nominal_yield=nominal_yield,
        current_yield=current_yield,
        yield_spread=yield_spread,
        price_spread=price_spread,
        bond_detail=bond_detail_schema,
        tranche_count=len(tranches),
        all_eligible_for_bonus=all_eligible,
        has_eligible_for_bonus=has_eligible,
        tranches=tranches,
        fee_in=sum((t.fee_in or Decimal("0") for t in tranches), Decimal("0")),
        closed_at=(
            max((t.closed_at for t in tranches if t.closed_at), default=None)
            if all(t.closed_at for t in tranches)
            else None
        ),
    )


def get_single_holding_detail(
    db: Session, user_id: int, holding_id: int, aggregate: bool = False
) -> HoldingSingleDetailResponse | None:
    query = (
        select(Holding)
        .options(joinedload(Holding.asset).joinedload(Asset.bond_detail))
        .options(joinedload(Holding.account))
        .where(Holding.user_id == user_id, Holding.id == holding_id)
    )
    h = db.execute(query).scalars().first()
    if not h:
        return None

    today = date.today()
    if not aggregate:
        return _build_single_holding_detail(h, today)

    group = _load_holding_group(db, user_id, h)
    return _build_aggregate_holding_detail(group, h, today)


def _fetch_asset_historical_prices(
    asset: Asset, start_date: date, end_date: date
) -> dict[str, Decimal]:
    """Fetch historical daily close prices (ISO date -> price) from Euronext or yfinance."""
    prices: dict[str, Decimal] = {}
    if start_date > end_date:
        return prices

    sym_upper = (asset.symbol or "").strip().upper()
    is_bond = is_bond_instrument(asset.instrument_type)
    is_mot = bool(asset.exchange and "mot" in asset.exchange.lower())
    is_italian_isin = bool(
        sym_upper.startswith("IT") and len(sym_upper) == 12 and sym_upper[2:].isalnum()
    )

    if is_bond or is_mot or is_italian_isin:
        try:
            from app.services.euronext import fetch_euronext_chart_prices

            chart_prices = fetch_euronext_chart_prices(sym_upper)
            start_iso = start_date.isoformat()
            end_iso = end_date.isoformat()
            for d_str, price in chart_prices.items():
                if start_iso <= d_str <= end_iso and price > Decimal("0"):
                    prices[d_str] = price
        except Exception as e:
            logger.warning("Error fetching Euronext chart prices for %s: %s", asset.symbol, e)
    else:
        try:
            from app.services.price_provider import _normalize_yfinance_symbol
            import yfinance as yf

            yf_symbol = _normalize_yfinance_symbol(asset.symbol, asset.exchange)
            ticker = yf.Ticker(yf_symbol)
            hist = ticker.history(
                start=start_date.isoformat(),
                end=(end_date + timedelta(days=1)).isoformat(),
            )
            if not hist.empty:
                start_iso = start_date.isoformat()
                end_iso = end_date.isoformat()
                for idx, row in hist.iterrows():
                    d_str = idx.strftime("%Y-%m-%d")
                    if start_iso <= d_str <= end_iso:
                        val = row.get("Close")
                        if val is not None and not (isinstance(val, float) and val != val):
                            prices[d_str] = Decimal(str(round(float(val), 4)))
        except Exception as e:
            logger.warning("Error fetching yfinance history for %s: %s", asset.symbol, e)

    return prices


def get_holding_price_history(
    db: Session, user_id: int, holding_id: int, aggregate: bool = False
) -> HoldingPriceHistoryResponse | None:
    query = (
        select(Holding)
        .options(joinedload(Holding.asset).joinedload(Asset.bond_detail))
        .where(Holding.user_id == user_id, Holding.id == holding_id)
    )
    h = db.execute(query).scalars().first()
    if not h:
        return None

    today = date.today()
    group = _load_holding_group(db, user_id, h) if aggregate else [h]
    total_qty = sum((t.quantity for t in group), Decimal("0"))
    if aggregate and total_qty > 0:
        avg_cost = (
            sum((t.avg_cost * t.quantity for t in group), Decimal("0")) / total_qty
        )
        entry_date = min(t.entry_date for t in group)
    else:
        avg_cost = h.avg_cost
        entry_date = h.entry_date

    current_price = _resolve_current_price(h)
    is_bond = is_bond_instrument(h.asset.instrument_type)
    nom_price = Decimal("100.00") if is_bond else avg_cost

    points: list[HoldingPriceHistoryPoint] = []
    points_dict: dict[str, Decimal] = {}
    start_history_date = entry_date

    # 1. Purchase point at entry_date (fallback)
    points_dict[entry_date.isoformat()] = avg_cost

    # 2. Check stored snapshots from PositionDailySnapshot
    snapshots_query = (
        select(PositionDailySnapshot)
        .where(
            PositionDailySnapshot.account_id == h.account_id,
            PositionDailySnapshot.symbol == h.asset.symbol,
            PositionDailySnapshot.snapshot_date >= start_history_date,
            PositionDailySnapshot.snapshot_date <= today,
        )
        .order_by(PositionDailySnapshot.snapshot_date.asc())
    )
    snapshots = db.execute(snapshots_query).scalars().all()
    for s in snapshots:
        if s.close_price > Decimal("0"):
            points_dict[s.snapshot_date.isoformat()] = s.close_price

    # 3. Fetch historical market prices (Euronext for bonds, yfinance for equities/ETFs)
    fetch_start_date = (snapshots[-1].snapshot_date + timedelta(days=1)) if snapshots else start_history_date
    if fetch_start_date <= today:
        points_dict.update(_fetch_asset_historical_prices(h.asset, fetch_start_date, today))

    # 4. Today's live price point
    points_dict[today.isoformat()] = current_price

    # Sort historical points
    for d_str in sorted(points_dict.keys()):
        points.append(
            HoldingPriceHistoryPoint(
                date=d_str,
                market_price=points_dict[d_str],
                nominal_price=nom_price,
                avg_cost=avg_cost,
                is_projection=False,
            )
        )

    # 4. If bond, generate pull-to-par projection points from today to maturity_date
    if is_bond and h.asset.bond_detail and h.asset.bond_detail.maturity_date > today:
        mat_date = h.asset.bond_detail.maturity_date
        total_days = (mat_date - today).days
        price_gap = nom_price - current_price

        step_days = max(90, total_days // 8)
        curr_d = today + timedelta(days=step_days)
        while curr_d < mat_date:
            elapsed = (curr_d - today).days
            progress = Decimal(str(elapsed)) / Decimal(str(total_days))
            proj_price = (current_price + (price_gap * progress)).quantize(Decimal("0.01"))
            points.append(
                HoldingPriceHistoryPoint(
                    date=curr_d.isoformat(),
                    market_price=proj_price,
                    nominal_price=nom_price,
                    avg_cost=avg_cost,
                    is_projection=True,
                )
            )
            curr_d += timedelta(days=step_days)

        points.append(
            HoldingPriceHistoryPoint(
                date=mat_date.isoformat(),
                market_price=nom_price,
                nominal_price=nom_price,
                avg_cost=avg_cost,
                is_projection=True,
            )
        )

    return HoldingPriceHistoryResponse(
        symbol=h.asset.symbol,
        name=h.asset.name,
        instrument_type=h.asset.instrument_type,
        nominal_price=nom_price,
        avg_cost=avg_cost,
        current_price=current_price,
        points=points,
    )


def get_portfolio_summary(
    db: Session, user_id: int, account_id: int | None = None
) -> list[PortfolioSummaryResponse]:
    holdings = get_holding_details(db, user_id, account_id)

    acc_groups: dict[int, dict] = {}
    for h in holdings:
        if h.account_id not in acc_groups:
            acc_group = db.get(Holding, h.id)
            account_name = acc_group.account.name if acc_group and acc_group.account else f"Account {h.account_id}"
            acc_groups[h.account_id] = {
                "account_name": account_name,
                "total_value": Decimal("0"),
                "total_cost": Decimal("0"),
                "total_return": Decimal("0"),
                "holdings_count": 0,
            }
        acc_groups[h.account_id]["total_value"] += h.market_value
        acc_groups[h.account_id]["total_cost"] += (h.market_value - h.return_value)
        acc_groups[h.account_id]["holdings_count"] += 1

    results: list[PortfolioSummaryResponse] = []
    for acc_id, data in acc_groups.items():
        total_cost = data["total_cost"]
        total_return = data["total_value"] - total_cost
        return_pct = (total_return / total_cost * Decimal("100")) if total_cost != 0 else Decimal("0")
        results.append(
            PortfolioSummaryResponse(
                account_id=acc_id,
                account_name=data["account_name"],
                total_value=data["total_value"],
                total_cost=total_cost,
                total_return=total_return,
                total_return_pct=return_pct,
                holdings_count=data["holdings_count"],
            )
        )

    return results


def recompute_portfolio_snapshot(
    db: Session, snapshot_date: date, user_id: int
) -> int:
    summaries = get_portfolio_summary(db, user_id)
    upserts = 0

    for s in summaries:
        snapshot = db.execute(
            select(PortfolioSnapshot).where(
                PortfolioSnapshot.account_id == s.account_id,
                PortfolioSnapshot.snapshot_date == snapshot_date,
            )
        ).scalar_one_or_none()

        if snapshot is None:
            snapshot = PortfolioSnapshot(
                account_id=s.account_id,
                snapshot_date=snapshot_date,
            )
            db.add(snapshot)

        snapshot.total_value = s.total_value
        snapshot.total_cost = s.total_cost
        snapshot.total_return = s.total_return
        snapshot.total_return_pct = s.total_return_pct
        upserts += 1

    db.commit()
    return upserts


def _value_holding_on_date(h: Holding, price: Decimal, snap_date: date) -> tuple[Decimal, Decimal]:
    """Compute (market_value, cost_basis) for a holding on a given date using a clean price."""
    qty = h.quantity
    is_bond = is_bond_instrument(h.asset.instrument_type)
    if is_bond and h.asset.bond_detail:
        bd = h.asset.bond_detail
        accrued = calculate_accrued_interest(bd, snap_date, nominal=Decimal("100"))
        dirty_price = price + accrued
        mkt_val = (qty * dirty_price) / Decimal("100")
        acc_in = h.accrued_interest_in or Decimal("0")
        cost_basis = (qty * (h.avg_cost + acc_in)) / Decimal("100") + (h.fee_in or Decimal("0"))
        return mkt_val, cost_basis
    if is_bond:
        mkt_val = (qty * price) / Decimal("100")
        cost_basis = (qty * h.avg_cost) / Decimal("100") + (h.fee_in or Decimal("0"))
        return mkt_val, cost_basis
    mkt_val = price * qty
    cost_basis = h.avg_cost * qty + (h.fee_in or Decimal("0"))
    return mkt_val, cost_basis


def backfill_portfolio_snapshots(
    db: Session,
    user_id: int,
    days: int = 90,
    account_id: int | None = None,
    overwrite: bool = False,
) -> dict[str, int]:
    """Backfill missing daily PortfolioSnapshot rows using historical market prices."""
    today = date.today()
    end_date = today - timedelta(days=1)
    start_date = today - timedelta(days=days)
    if start_date > end_date:
        return {"created": 0, "updated": 0, "skipped": 0, "days": days}

    acc_query = select(Account.id).where(Account.user_id == user_id)
    if account_id is not None:
        acc_query = acc_query.where(Account.id == account_id)
    account_ids = list(db.execute(acc_query).scalars().all())
    if not account_ids:
        return {"created": 0, "updated": 0, "skipped": 0, "days": days}

    holdings_query = (
        select(Holding)
        .options(joinedload(Holding.asset).joinedload(Asset.bond_detail))
        .where(
            Holding.user_id == user_id,
            Holding.account_id.in_(account_ids),
            Holding.entry_date <= end_date,
        )
    )
    holdings = list(db.execute(holdings_query).scalars().all())
    holdings = [h for h in holdings if h.exit_date is None or h.exit_date > start_date]
    if not holdings:
        return {"created": 0, "updated": 0, "skipped": 0, "days": days}

    earliest_entry = min(h.entry_date for h in holdings)
    effective_start = max(start_date, earliest_entry)

    existing_rows = db.execute(
        select(PortfolioSnapshot).where(
            PortfolioSnapshot.account_id.in_(account_ids),
            PortfolioSnapshot.snapshot_date >= effective_start,
            PortfolioSnapshot.snapshot_date <= end_date,
        )
    ).scalars().all()
    existing_by_key = {(row.account_id, row.snapshot_date): row for row in existing_rows}

    # Pre-fetch historical prices once per unique asset
    price_cache: dict[int, dict[str, Decimal]] = {}
    market_dates: set[str] = set()
    for h in holdings:
        if h.asset_id not in price_cache:
            asset_prices = _fetch_asset_historical_prices(h.asset, effective_start, end_date)
            price_cache[h.asset_id] = asset_prices
            market_dates.update(asset_prices.keys())

    # Build sorted trading dates (market dates or weekdays where holdings are open if no market dates)
    candidate_dates: list[date] = []
    cur = effective_start
    while cur <= end_date:
        cur_iso = cur.isoformat()
        if (market_dates and cur_iso in market_dates) or (not market_dates and cur.weekday() < 5):
            candidate_dates.append(cur)
        cur += timedelta(days=1)

    last_known_price: dict[int, Decimal] = {}
    created = 0
    updated = 0
    skipped = 0

    for d in candidate_dates:
        d_iso = d.isoformat()
        for asset_id, prices_map in price_cache.items():
            if d_iso in prices_map:
                last_known_price[asset_id] = prices_map[d_iso]

        for acc_id in account_ids:
            open_holdings = [
                h
                for h in holdings
                if h.account_id == acc_id
                and h.entry_date <= d
                and (h.exit_date is None or h.exit_date > d)
            ]
            if not open_holdings:
                continue

            existing = existing_by_key.get((acc_id, d))
            if existing is not None and not overwrite:
                skipped += 1
                continue

            total_val = Decimal("0")
            total_cost = Decimal("0")
            for h in open_holdings:
                price = price_cache.get(h.asset_id, {}).get(d_iso) or last_known_price.get(h.asset_id) or h.avg_cost
                mkt_val, cost_basis = _value_holding_on_date(h, price, d)
                total_val += mkt_val
                total_cost += cost_basis

            total_ret = total_val - total_cost
            ret_pct = (total_ret / total_cost * Decimal("100")) if total_cost != Decimal("0") else Decimal("0")

            if existing is None:
                snap = PortfolioSnapshot(
                    account_id=acc_id,
                    snapshot_date=d,
                    total_value=total_val,
                    total_cost=total_cost,
                    total_return=total_ret,
                    total_return_pct=ret_pct,
                )
                db.add(snap)
                created += 1
            else:
                existing.total_value = total_val
                existing.total_cost = total_cost
                existing.total_return = total_ret
                existing.total_return_pct = ret_pct
                updated += 1

    db.commit()
    return {"created": created, "updated": updated, "skipped": skipped, "days": days}


def get_daily_pnl_series(
    db: Session, user_id: int, account_id: int | None = None
) -> list[DailyPnlPoint]:
    """Build a day-by-day P&L series from portfolio snapshots, cash-adjusted.

    Values across the user's accounts are aggregated per snapshot_date.
    `day_pnl` is the day-over-day change in total portfolio value minus the
    net cash flow that day (deposits add cash, withdrawals remove cash), so
    moving money in/out does not count as a gain or loss.
    `cumulative_pnl` is the running sum of those adjusted daily changes.
    """
    query = (
        select(PortfolioSnapshot)
        .join(Account, Account.id == PortfolioSnapshot.account_id)
        .where(Account.user_id == user_id)
        .order_by(PortfolioSnapshot.snapshot_date.asc())
    )
    if account_id is not None:
        query = query.where(PortfolioSnapshot.account_id == account_id)

    rows = db.execute(query).scalars().all()

    by_date: dict[date, dict[str, Decimal]] = {}
    for snapshot in rows:
        entry = by_date.setdefault(
            snapshot.snapshot_date,
            {"total_value": Decimal("0"), "total_cost": Decimal("0")},
        )
        entry["total_value"] += snapshot.total_value
        entry["total_cost"] += snapshot.total_cost

    # Net cash flow per date: deposits (+) minus withdrawals (−)
    ledger_query = (
        select(CashLedgerEntry)
        .join(Account, Account.id == CashLedgerEntry.account_id)
        .where(Account.user_id == user_id)
    )
    if account_id is not None:
        ledger_query = ledger_query.where(CashLedgerEntry.account_id == account_id)
    cash_flow_by_date: dict[date, Decimal] = {}
    investment_inflow_by_date: dict[date, Decimal] = {}
    for entry in db.execute(ledger_query).scalars().all():
        if entry.entry_type == "deposit":
            delta = entry.amount
        elif entry.entry_type == "withdrawal":
            delta = -entry.amount
        elif entry.entry_type in INVESTMENT_INFLOW_TYPES:
            # Income/divestment cash leaves the invested portfolio: treat it as a
            # negative external flow so it does not look like a market loss.
            delta = -entry.amount
            investment_inflow_by_date[entry.entry_date] = (
                investment_inflow_by_date.get(entry.entry_date, Decimal("0"))
                + entry.amount
            )
        else:
            delta = Decimal("0")
        cash_flow_by_date[entry.entry_date] = cash_flow_by_date.get(entry.entry_date, Decimal("0")) + delta

    # Include today's live holdings so exits/coupons are reflected immediately,
    # even before the next daily snapshot job runs.
    today = date.today()
    if today not in by_date:
        live_summaries = get_portfolio_summary(db, user_id, account_id)
        if live_summaries:
            by_date[today] = {
                "total_value": sum(
                    (item.total_value for item in live_summaries), Decimal("0")
                ),
                "total_cost": sum(
                    (item.total_cost for item in live_summaries), Decimal("0")
                ),
            }

    result: list[DailyPnlPoint] = []
    prev_value: Decimal | None = None
    cumulative_pnl = Decimal("0")
    cumulative_investment_inflows = Decimal("0")
    inflow_dates = sorted(investment_inflow_by_date)
    inflow_index = 0
    for d in sorted(by_date):
        entry = by_date[d]
        value = entry["total_value"]
        cost = entry["total_cost"]

        while (
            inflow_index < len(inflow_dates)
            and inflow_dates[inflow_index] <= d
        ):
            cumulative_investment_inflows += investment_inflow_by_date[
                inflow_dates[inflow_index]
            ]
            inflow_index += 1

        net_cash_flow = cash_flow_by_date.get(d, Decimal("0"))
        if prev_value is None:
            day_pnl = Decimal("0")
        else:
            day_pnl = (value - prev_value) - net_cash_flow
        day_pnl_pct = (day_pnl / prev_value * Decimal("100")) if prev_value else Decimal("0")
        cumulative_pnl += day_pnl

        result.append(
            DailyPnlPoint(
                date=d.isoformat(),
                total_value=value,
                total_cost=cost,
                total_return=value - cost,
                day_pnl=day_pnl,
                day_pnl_pct=day_pnl_pct,
                cumulative_pnl=cumulative_pnl,
                net_cash_flow=net_cash_flow,
                investment_inflows=cumulative_investment_inflows,
                total_wealth=value + cumulative_investment_inflows,
            )
        )
        prev_value = value

    return result

def get_all_assets_pnl_series(
    db: Session, user_id: int
) -> list[AllAssetsPnlPoint]:
    """Day-by-day P&L across BOTH tracking systems: long-term holdings
    (PortfolioSnapshot) and open trade positions (PositionDailySnapshot),
    cash-adjusted. `trades_value` is the current market value of open
    positions (PositionDailySnapshot.market_value); realized and unrealized
    P&L are already embedded in market value, so they must not be added.
    """
    by_date: dict[date, dict[str, Decimal]] = {}

    # Holdings (portfolio snapshots) per date
    portfolio_query = (
        select(PortfolioSnapshot)
        .join(Account, Account.id == PortfolioSnapshot.account_id)
        .where(Account.user_id == user_id)
    )
    for snapshot in db.execute(portfolio_query).scalars().all():
        entry = by_date.setdefault(
            snapshot.snapshot_date,
            {"holdings": Decimal("0"), "trades": Decimal("0")},
        )
        entry["holdings"] += snapshot.total_value

    # Trade positions per date
    positions_query = (
        select(PositionDailySnapshot)
        .join(Account, Account.id == PositionDailySnapshot.account_id)
        .where(Account.user_id == user_id)
    )
    for position in db.execute(positions_query).scalars().all():
        entry = by_date.setdefault(
            position.snapshot_date,
            {"holdings": Decimal("0"), "trades": Decimal("0")},
        )
        entry["trades"] += position.market_value

    # Net cash flow per date: deposits (+) minus withdrawals (−)
    ledger_query = (
        select(CashLedgerEntry)
        .join(Account, Account.id == CashLedgerEntry.account_id)
        .where(Account.user_id == user_id)
    )
    cash_flow_by_date: dict[date, Decimal] = {}
    investment_inflow_by_date: dict[date, Decimal] = {}
    for entry in db.execute(ledger_query).scalars().all():
        if entry.entry_type == "deposit":
            delta = entry.amount
        elif entry.entry_type == "withdrawal":
            delta = -entry.amount
        elif entry.entry_type in INVESTMENT_INFLOW_TYPES:
            # Income/divestment cash leaves the invested portfolio: treat it as a
            # negative external flow so it does not look like a market loss.
            delta = -entry.amount
            investment_inflow_by_date[entry.entry_date] = (
                investment_inflow_by_date.get(entry.entry_date, Decimal("0"))
                + entry.amount
            )
        else:
            delta = Decimal("0")
        cash_flow_by_date[entry.entry_date] = cash_flow_by_date.get(entry.entry_date, Decimal("0")) + delta
    result: list[AllAssetsPnlPoint] = []
    prev_total: Decimal | None = None
    cumulative_pnl = Decimal("0")
    cumulative_investment_inflows = Decimal("0")
    inflow_dates = sorted(investment_inflow_by_date)
    inflow_index = 0
    for d in sorted(by_date):
        entry = by_date[d]
        holdings_value = entry["holdings"]
        trades_value = entry["trades"]
        total_value = holdings_value + trades_value

        while (
            inflow_index < len(inflow_dates)
            and inflow_dates[inflow_index] <= d
        ):
            cumulative_investment_inflows += investment_inflow_by_date[
                inflow_dates[inflow_index]
            ]
            inflow_index += 1

        net_cash_flow = cash_flow_by_date.get(d, Decimal("0"))
        if prev_total is None:
            day_pnl = Decimal("0")
        else:
            day_pnl = (total_value - prev_total) - net_cash_flow
        day_pnl_pct = (day_pnl / prev_total * Decimal("100")) if prev_total else Decimal("0")
        cumulative_pnl += day_pnl

        result.append(
            AllAssetsPnlPoint(
                date=d.isoformat(),
                holdings_value=holdings_value,
                trades_value=trades_value,
                total_value=total_value,
                day_pnl=day_pnl,
                day_pnl_pct=day_pnl_pct,
                cumulative_pnl=cumulative_pnl,
                net_cash_flow=net_cash_flow,
                investment_inflows=cumulative_investment_inflows,
                total_wealth=total_value + cumulative_investment_inflows,
            )
        )
        prev_total = total_value

    return result


def get_portfolio_risk_metrics(
    db: Session, user_id: int, account_id: int | None = None
) -> dict:
    """Compute covariance-aware portfolio risk metrics from stored daily snapshots."""
    holdings = get_holding_details(db, user_id, account_id)
    val_by_symbol: dict[str, float] = {}
    for h in holdings:
        if h.market_value > Decimal("0"):
            val_by_symbol[h.asset_symbol] = val_by_symbol.get(h.asset_symbol, 0.0) + float(h.market_value)

    if not val_by_symbol:
        return {"available": False, "reason": "No open holdings with positive market value"}

    acc_query = select(Account.id).where(Account.user_id == user_id)
    if account_id is not None:
        acc_query = acc_query.where(Account.id == account_id)
    account_ids = db.execute(acc_query).scalars().all()
    if not account_ids:
        return {"available": False, "reason": "No matching accounts"}

    symbols = sorted(val_by_symbol.keys())
    snaps = (
        db.execute(
            select(PositionDailySnapshot)
            .where(
                PositionDailySnapshot.account_id.in_(account_ids),
                PositionDailySnapshot.symbol.in_(symbols),
            )
            .order_by(PositionDailySnapshot.snapshot_date.asc())
        )
        .scalars()
        .all()
    )

    prices_by_sym: dict[str, dict[date, float]] = {sym: {} for sym in symbols}
    for s in snaps:
        if s.close_price > Decimal("0"):
            prices_by_sym[s.symbol][s.snapshot_date] = float(s.close_price)

    # Keep symbols with >= 6 snapshot dates so we have >= 5 return observations
    eligible = [sym for sym in symbols if len(prices_by_sym[sym]) >= 6]
    if not eligible:
        return {"available": False, "reason": "Insufficient daily snapshot history (need >= 6 days)"}

    common_dates = sorted(set.intersection(*(set(prices_by_sym[sym].keys()) for sym in eligible)))
    if len(common_dates) < 6:
        return {"available": False, "reason": "Insufficient overlapping snapshot dates"}

    ret_cols = [
        returns_from_values([prices_by_sym[sym][d] for d in common_dates])
        for sym in eligible
    ]
    n_obs = min(len(col) for col in ret_cols)
    if n_obs < 5:
        return {"available": False, "reason": "Insufficient return observations"}

    returns_matrix = [[col[i] for col in ret_cols] for i in range(n_obs)]
    raw_weights = [val_by_symbol[sym] for sym in eligible]
    total_w = sum(raw_weights)
    norm_weights = [round(w / total_w, 6) for w in raw_weights] if total_w > 0 else []

    risk = compute_portfolio_risk(returns_matrix, raw_weights, periods_per_year=252.0)
    if risk is None:
        return {"available": False, "reason": "Unable to compute covariance metrics"}

    return {
        "available": True,
        "symbols": eligible,
        "weights": norm_weights,
        "risk": risk.to_dict(),
    }
