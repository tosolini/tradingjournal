from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.models import (
    Account,
    Asset,
    HoldingExit,
    PortfolioSnapshot,
    PositionDailySnapshot,
    Trade,
    TradeExecution,
    User,
)
from app.services.portfolio import get_all_assets_pnl_series, get_holding_details
from app.services.pnl import compute_weighted_average_pnl
from app.services.price_provider import get_current_price
from app.services.quant import evaluate_strategy_health, returns_from_values


def compute_dashboard_kpis(db: Session, current_user: User) -> dict:
    trades = (
        db.execute(
            select(Trade).where(Trade.user_id == current_user.id).order_by(Trade.created_at)
        )
        .scalars()
        .all()
    )

    executions_by_trade: dict[int, list[TradeExecution]] = defaultdict(list)
    if trades:
        executions = (
            db.execute(
                select(TradeExecution).where(
                    TradeExecution.trade_id.in_([trade.id for trade in trades])
                )
            )
            .scalars()
            .all()
        )
        for execution in executions:
            executions_by_trade[execution.trade_id].append(execution)

    currencies: set[str] = set()
    yearly_tax_currency: set[str] = set()
    wins = 0
    losses = 0
    breakeven = 0
    realized = Decimal("0")
    unrealized = Decimal("0")
    gross_wins = Decimal("0")
    gross_losses = Decimal("0")
    open_positions = 0
    current_year = date.today().year
    year_start = datetime(current_year, 1, 1, tzinfo=UTC)
    immediate_tax = Decimal("0")
    immediate_tax_std = Decimal("0")
    immediate_tax_gov = Decimal("0")
    loss_offset = Decimal("0")
    loss_offset_std = Decimal("0")
    loss_offset_gov = Decimal("0")
    nominal_loss = Decimal("0")
    year_end_std_buckets: dict[int, Decimal] = defaultdict(lambda: Decimal("0"))
    year_end_gov_buckets: dict[int, Decimal] = defaultdict(lambda: Decimal("0"))
    year_end_std_rates: dict[int, Decimal] = {}
    year_end_gov_rates: dict[int, Decimal] = {}
    monthly: dict[str, dict] = {}
    weekly: dict[str, dict] = {}
    trade_rows: list[dict] = []

    for trade in trades:
        if trade.account and trade.account.base_currency:
            currencies.add(str(trade.account.base_currency).upper())
        executions = executions_by_trade.get(trade.id, [])
        if not executions:
            continue
        pnl = compute_weighted_average_pnl(executions)
        net = pnl.net_realized_pnl
        closed_at = trade.closed_at or max(execution.executed_at for execution in executions)
        if closed_at.tzinfo is None:
            closed_at = closed_at.replace(tzinfo=UTC)

        realized += net
        unrealized += pnl.unrealized_pnl
        if pnl.position_qty > 0:
            open_positions += 1

        if trade.status == "close":
            if net > 0:
                wins += 1
                gross_wins += net
            elif net < 0:
                losses += 1
                gross_losses += abs(net)
            else:
                breakeven += 1

            broker = trade.account.broker if trade.account and trade.account.broker else None
            broker_id = broker.id if broker else trade.account_id
            mode = str(broker.capital_gain_mode if broker else "immediate").lower()
            std_rate = Decimal(str(broker.capital_gain_rate if broker else Decimal("26.00")))
            gov_rate = Decimal(str(broker.capital_gain_rate_gov if broker else Decimal("12.50")))
            is_gov = str(trade.instrument_type or "stock").strip().lower() in {"government_bond", "titolo_di_stato"}
            rate = gov_rate if is_gov else std_rate
            yearly_tax_currency.add((trade.account.base_currency if trade.account else "EUR").upper())

            if closed_at >= year_start:
                if mode == "year_end":
                    if is_gov:
                        year_end_gov_buckets[broker_id] += net
                    else:
                        year_end_std_buckets[broker_id] += net
                    year_end_std_rates.setdefault(broker_id, std_rate)
                    year_end_gov_rates.setdefault(broker_id, gov_rate)
                else:
                    if net > 0:
                        tax = net * rate / Decimal("100")
                        immediate_tax += tax
                        if is_gov:
                            immediate_tax_gov += tax
                        else:
                            immediate_tax_std += tax
                    elif net < 0:
                        loss = abs(net)
                        nominal_loss += loss
                        if is_gov:
                            loss_offset_gov += loss
                            # Italian tax rule: Gov bond loss weighted at (12.5 / 26) in standard basket
                            weighted_factor = (gov_rate / std_rate) if std_rate > 0 else Decimal("0.480769")
                            loss_offset += loss * weighted_factor
                        else:
                            loss_offset_std += loss
                            loss_offset += loss

            month_key = closed_at.strftime("%Y-%m")
            bucket = monthly.setdefault(month_key, {"realized": Decimal("0"), "count": 0})
            bucket["realized"] += net
            bucket["count"] += 1

            iso_year, iso_week, _ = closed_at.isocalendar()
            week_key = f"{iso_year}-W{iso_week:02d}"
            w_bucket = weekly.setdefault(week_key, {"realized": Decimal("0"), "count": 0})
            w_bucket["realized"] += net
            w_bucket["count"] += 1

        trade_rows.append(
            {
                "trade": trade,
                "net": net,
                "return_pct": pnl.return_pct,
                "closed_at": closed_at,
            }
        )

    # Holding exits contribute to realized P&L, monthly/weekly stats and taxes.
    holding_exits = db.execute(
        select(HoldingExit)
        .options(
            joinedload(HoldingExit.asset),
            joinedload(HoldingExit.account).joinedload(Account.broker),
        )
        .where(HoldingExit.user_id == current_user.id)
    ).scalars().all()

    holding_realized = Decimal("0")
    holding_exits_count = 0
    for exit_event in holding_exits:
        holding_realized += exit_event.realized_pnl
        holding_exits_count += 1

        asset_currency = (
            exit_event.asset.currency if exit_event.asset and exit_event.asset.currency else "EUR"
        ).upper()
        currencies.add(asset_currency)
        yearly_tax_currency.add(asset_currency)

        month_key = exit_event.exit_date.strftime("%Y-%m")
        bucket = monthly.setdefault(month_key, {"realized": Decimal("0"), "count": 0})
        bucket["realized"] += exit_event.realized_pnl
        bucket["count"] += 1

        iso_year, iso_week, _ = exit_event.exit_date.isocalendar()
        week_key = f"{iso_year}-W{iso_week:02d}"
        w_bucket = weekly.setdefault(week_key, {"realized": Decimal("0"), "count": 0})
        w_bucket["realized"] += exit_event.realized_pnl
        w_bucket["count"] += 1

        broker = exit_event.account.broker if exit_event.account else None
        broker_id = broker.id if broker else exit_event.account_id
        mode = str(exit_event.tax_mode or (broker.capital_gain_mode if broker else "immediate")).lower()
        is_gov = (
            (exit_event.asset.instrument_type or "").strip().lower()
            in {"government_bond", "titolo_di_stato"}
            if exit_event.asset
            else False
        )
        std_rate = Decimal(str(broker.capital_gain_rate if broker else Decimal("26.00")))
        gov_rate = Decimal(str(broker.capital_gain_rate_gov if broker else Decimal("12.50")))

        if exit_event.exit_date >= year_start.date():
            if mode == "year_end":
                # Interest tax is withheld immediately; capital gain is deferred to year end.
                immediate_tax += exit_event.interest_tax
                if is_gov:
                    immediate_tax_gov += exit_event.interest_tax
                    year_end_gov_buckets[broker_id] += exit_event.realized_capital_gain
                    year_end_gov_rates[broker_id] = gov_rate
                else:
                    immediate_tax_std += exit_event.interest_tax
                    year_end_std_buckets[broker_id] += exit_event.realized_capital_gain
                    year_end_std_rates[broker_id] = std_rate
            else:
                immediate_tax += exit_event.capital_gain_tax + exit_event.interest_tax
                if is_gov:
                    immediate_tax_gov += exit_event.capital_gain_tax + exit_event.interest_tax
                else:
                    immediate_tax_std += exit_event.capital_gain_tax + exit_event.interest_tax

                if exit_event.realized_capital_gain < 0:
                    loss = abs(exit_event.realized_capital_gain)
                    nominal_loss += loss
                    if is_gov:
                        loss_offset_gov += loss
                        # Italian tax rule: Gov bond loss weighted at (12.5 / 26) in standard basket
                        weighted_factor = (
                            (gov_rate / std_rate) if std_rate > 0 else Decimal("0.480769")
                        )
                        loss_offset += loss * weighted_factor
                    else:
                        loss_offset_std += loss
                        loss_offset += loss

    realized += holding_realized

    all_year_end_broker_ids = set(list(year_end_std_buckets.keys()) + list(year_end_gov_buckets.keys()))
    for broker_id in all_year_end_broker_ids:
        s_rate = year_end_std_rates.get(broker_id, Decimal("26.00"))
        g_rate = year_end_gov_rates.get(broker_id, Decimal("12.50"))
        s_net = year_end_std_buckets.get(broker_id, Decimal("0"))
        g_net = year_end_gov_buckets.get(broker_id, Decimal("0"))

        weighted_factor = (g_rate / s_rate) if s_rate > 0 else Decimal("0.480769")
        g_net_std_eq = g_net * weighted_factor
        combined_net = s_net + g_net_std_eq

        if combined_net > 0:
            tax = combined_net * s_rate / Decimal("100")
            immediate_tax += tax
            if s_net > 0:
                immediate_tax_std += s_net * s_rate / Decimal("100")
            if g_net > 0:
                immediate_tax_gov += g_net * g_rate / Decimal("100")
        else:
            loss_offset += abs(combined_net)

        if s_net < 0:
            loss_offset_std += abs(s_net)
        if g_net < 0:
            loss_offset_gov += abs(g_net)
        nominal_loss += abs(min(s_net, Decimal("0"))) + abs(min(g_net, Decimal("0")))

    snapshots = db.execute(
        select(PositionDailySnapshot)
        .join(Account, Account.id == PositionDailySnapshot.account_id)
        .where(Account.user_id == current_user.id)
    ).scalars().all()
    equity_curve = [
        {
            "date": s.snapshot_date.isoformat(),
            "value": float(s.market_value),
        }
        for s in snapshots
    ]

    kpi_currency = "EUR"
    if len(currencies) == 1:
        kpi_currency = next(iter(currencies))
    elif len(currencies) > 1:
        kpi_currency = "MIX"

    tax_currency = next(iter(yearly_tax_currency), kpi_currency)

    win_rate = (
        Decimal(wins) / Decimal(wins + losses) * Decimal("100")
    ) if (wins + losses) > 0 else Decimal("0")
    profit_factor = (
        gross_wins / gross_losses if gross_losses > 0 else (gross_wins if wins > 0 else Decimal("0"))
    )
    avg_win = gross_wins / wins if wins > 0 else Decimal("0")
    avg_loss = gross_losses / losses if losses > 0 else Decimal("0")

    nonzero = [row for row in trade_rows if row["net"] != 0]
    best = max(nonzero, key=lambda row: row["net"]) if nonzero else None
    worst = min(nonzero, key=lambda row: row["net"]) if nonzero else None
    user_assets = (
        db.execute(select(Asset.id, Asset.symbol).where(Asset.user_id == current_user.id))
        .all()
    )
    symbol_to_asset_id = {sym.upper(): aid for aid, sym in user_assets if sym}


    def trade_stat(row: dict) -> dict:
        trade = row["trade"]
        sym_norm = (trade.symbol or "").strip().upper()
        return {
            "id": trade.id,
            "symbol": trade.symbol,
            "asset_id": symbol_to_asset_id.get(sym_norm),
            "side": trade.side,
            "status": trade.status,
            "net_pnl": str(row["net"]),
            "return_pct": float(row["return_pct"]),
            "closed_date": row["closed_at"].date().isoformat() if trade.status == "close" else None,
        }

    top_trades = [trade_stat(row) for row in sorted(trade_rows, key=lambda r: r["net"], reverse=True)[:8]]

    monthly_pnl = [
        {"month": key, "realized": str(bucket["realized"]), "count": bucket["count"]}
        for key, bucket in sorted(monthly.items())
    ]

    weekly_pnl = [
        {"week": key, "realized": str(bucket["realized"]), "count": bucket["count"]}
        for key, bucket in sorted(weekly.items())
    ]

    # ── Portfolio & Trades combined equity and cost basis history ────────
    account_ids = (
        db.execute(select(Account.id).where(Account.user_id == current_user.id)).scalars().all()
    )

    # 1. Holdings snapshots (PortfolioSnapshot) per account & date
    ps_by_acc_date: dict[tuple[int, date], tuple[Decimal, Decimal]] = {}
    if account_ids:
        ps_rows = (
            db.execute(
                select(PortfolioSnapshot)
                .where(PortfolioSnapshot.account_id.in_(account_ids))
                .order_by(PortfolioSnapshot.snapshot_date)
            )
            .scalars()
            .all()
        )
        for ps in ps_rows:
            # Fallback to total_cost if total_value was saved as 0 due to historical missing quote
            val = ps.total_value if ps.total_value > Decimal("0") else ps.total_cost
            ps_by_acc_date[(ps.account_id, ps.snapshot_date)] = (val, ps.total_cost)

    # 2. Open trade positions snapshots (PositionDailySnapshot) per account & date
    pds_by_acc_date: dict[tuple[int, date], dict[str, Decimal]] = defaultdict(
        lambda: {"val": Decimal("0"), "cost": Decimal("0")}
    )
    if account_ids:
        pds_rows = (
            db.execute(
                select(PositionDailySnapshot)
                .where(PositionDailySnapshot.account_id.in_(account_ids))
                .order_by(PositionDailySnapshot.snapshot_date)
            )
            .scalars()
            .all()
        )
        for pds in pds_rows:
            # Nominal cost basis of position = market_value - unrealized_pnl
            pos_cost = max(Decimal("0"), pds.market_value - pds.unrealized_pnl)
            pds_entry = pds_by_acc_date[(pds.account_id, pds.snapshot_date)]
            pds_entry["val"] += pds.market_value
            pds_entry["cost"] += pos_cost

    # Collect all historical snapshot dates across all user accounts
    all_dates = sorted(
        set([d for _, d in ps_by_acc_date.keys()] + [d for _, d in pds_by_acc_date.keys()])
    )
    ps_dates = set(dt for _, dt in ps_by_acc_date.keys())
    pds_dates = set(dt for _, dt in pds_by_acc_date.keys())

    holding_details = get_holding_details(db, current_user.id)
    acc_holding_intervals: dict[int, list[tuple[date, date | None]]] = defaultdict(list)
    for h in holding_details:
        acc_holding_intervals[h.account_id].append((h.entry_date, h.exit_date))

    def had_open_holdings_on_date(acc_id: int, d: date) -> bool:
        for entry_d, exit_d in acc_holding_intervals.get(acc_id, []):
            if entry_d <= d and (exit_d is None or exit_d >= d):
                return True
        return False

    acc_open_intervals: dict[int, list[tuple[date, date | None]]] = defaultdict(list)
    for t in trades:
        t_execs = executions_by_trade.get(t.id, [])
        if not t_execs:
            continue
        entry_d = min(e.executed_at.date() for e in t_execs)
        closed_d = (
            t.closed_at.date()
            if t.closed_at
            else max(e.executed_at.date() for e in t_execs)
        ) if t.status == "close" else None
        acc_open_intervals[t.account_id].append((entry_d, closed_d))

    def had_open_trades_on_date(acc_id: int, d: date) -> bool:
        for entry_d, closed_d in acc_open_intervals.get(acc_id, []):
            if entry_d <= d and (closed_d is None or closed_d >= d):
                return True
        return False

    by_date: dict[date, dict[str, Decimal]] = {}
    last_ps = {acc_id: (Decimal("0"), Decimal("0")) for acc_id in account_ids}
    last_pds = {acc_id: (Decimal("0"), Decimal("0")) for acc_id in account_ids}

    for d in all_dates:
        for acc_id in account_ids:
            if (acc_id, d) in ps_by_acc_date:
                last_ps[acc_id] = ps_by_acc_date[(acc_id, d)]
            else:
                if acc_holding_intervals.get(acc_id):
                    if had_open_holdings_on_date(acc_id, d):
                        pass
                    else:
                        last_ps[acc_id] = (Decimal("0"), Decimal("0"))
                elif d not in ps_dates:
                    pass
                else:
                    last_ps[acc_id] = (Decimal("0"), Decimal("0"))

            if (acc_id, d) in pds_by_acc_date:
                pds_item = pds_by_acc_date[(acc_id, d)]
                last_pds[acc_id] = (pds_item["val"], pds_item["cost"])
            else:
                if acc_open_intervals.get(acc_id):
                    if had_open_trades_on_date(acc_id, d):
                        pass
                    else:
                        last_pds[acc_id] = (Decimal("0"), Decimal("0"))
                elif d not in pds_dates:
                    pass
                else:
                    last_pds[acc_id] = (Decimal("0"), Decimal("0"))
        holdings_val = sum(last_ps[a][0] for a in account_ids)
        holdings_cost = sum(last_ps[a][1] for a in account_ids)
        trades_val = sum(last_pds[a][0] for a in account_ids)
        trades_cost = sum(last_pds[a][1] for a in account_ids)
        tot_val = holdings_val + trades_val
        tot_cost = holdings_cost + trades_cost
        by_date[d] = {
            "value": tot_val,
            "cost": tot_cost,
            "holdings_value": holdings_val,
            "holdings_cost": holdings_cost,
            "trades_value": trades_val,
            "trades_cost": trades_cost,
        }
    # 3. Live current day mark-to-market and nominal cost basis
    live_holdings_val = sum((h.market_value for h in holding_details), Decimal("0"))
    # Cost basis per tranche: market_value - unrealized return. This is bond-aware
    # (includes the /100 nominal factor and the accrued interest paid at purchase).
    live_holdings_cost = sum(
        (h.market_value - h.return_value for h in holding_details), Decimal("0")
    )

    live_trades_val = Decimal("0")
    live_trades_cost = Decimal("0")
    earliest_open_date: date | None = None
    earliest_holdings_date: date | None = None
    earliest_trades_date: date | None = None
    live_quotes: dict[tuple[str, str | None], Decimal | None] = {}
    for trade in trades:
        if trade.status == "open":
            t_execs = executions_by_trade.get(trade.id, [])
            if t_execs:
                quote_key = (trade.symbol, trade.market)
                if quote_key not in live_quotes:
                    live_quotes[quote_key] = get_current_price(
                        trade.symbol, trade.market
                    )
                t_pnl = compute_weighted_average_pnl(
                    t_execs, market_price=live_quotes[quote_key]
                )
                if t_pnl.position_qty > Decimal("0"):
                    live_trades_val += t_pnl.market_value
                    live_trades_cost += t_pnl.average_entry_price * abs(t_pnl.position_qty)
                    for ex in t_execs:
                        ex_date = ex.executed_at.date()
                        if earliest_trades_date is None or ex_date < earliest_trades_date:
                            earliest_trades_date = ex_date
                        if earliest_open_date is None or ex_date < earliest_open_date:
                            earliest_open_date = ex_date
    for h in holding_details:
        if earliest_holdings_date is None or h.entry_date < earliest_holdings_date:
            earliest_holdings_date = h.entry_date
        if earliest_open_date is None or h.entry_date < earliest_open_date:
            earliest_open_date = h.entry_date
    today = date.today()
    live_total_val = live_holdings_val + live_trades_val
    live_total_cost = live_holdings_cost + live_trades_cost

    if live_total_cost > Decimal("0") or live_total_val > Decimal("0") or not by_date:
        by_date[today] = {
            "value": live_total_val,
            "cost": live_total_cost,
            "holdings_value": live_holdings_val,
            "holdings_cost": live_holdings_cost,
            "trades_value": live_trades_val,
            "trades_cost": live_trades_cost,
        }

    # Ensure at least 2 points if active positions exist so the chart can draw
    if len(by_date) == 1 and live_total_cost > Decimal("0"):
        start_date = (
            earliest_open_date
            if earliest_open_date and earliest_open_date < today
            else (today - timedelta(days=1))
        )
        if start_date not in by_date:
            by_date[start_date] = {
                "value": live_total_cost,
                "cost": live_total_cost,
                "holdings_value": live_holdings_cost,
                "holdings_cost": live_holdings_cost,
                "trades_value": live_trades_cost,
                "trades_cost": live_trades_cost,
            }

    # Ensure at least 2 points for category-specific series if active positions exist
    active_trade_points = sum(
        1
        for item in by_date.values()
        if item.get("trades_cost", Decimal("0")) > Decimal("0")
        or item.get("trades_value", Decimal("0")) > Decimal("0")
    )
    if active_trade_points == 1 and (live_trades_cost > Decimal("0") or live_trades_val > Decimal("0")):
        t_start = (
            earliest_trades_date
            if earliest_trades_date and earliest_trades_date < today
            else (today - timedelta(days=1))
        )
        if t_start in by_date:
            by_date[t_start]["trades_value"] = live_trades_cost
            by_date[t_start]["trades_cost"] = live_trades_cost
        else:
            by_date[t_start] = {
                "value": live_trades_cost,
                "cost": live_trades_cost,
                "holdings_value": Decimal("0"),
                "holdings_cost": Decimal("0"),
                "trades_value": live_trades_cost,
                "trades_cost": live_trades_cost,
            }

    active_holding_points = sum(
        1
        for item in by_date.values()
        if item.get("holdings_cost", Decimal("0")) > Decimal("0")
        or item.get("holdings_value", Decimal("0")) > Decimal("0")
    )
    if active_holding_points == 1 and (live_holdings_cost > Decimal("0") or live_holdings_val > Decimal("0")):
        h_start = (
            earliest_holdings_date
            if earliest_holdings_date and earliest_holdings_date < today
            else (today - timedelta(days=1))
        )
        if h_start in by_date:
            by_date[h_start]["holdings_value"] = live_holdings_cost
            by_date[h_start]["holdings_cost"] = live_holdings_cost
        else:
            by_date[h_start] = {
                "value": live_holdings_cost,
                "cost": live_holdings_cost,
                "holdings_value": live_holdings_cost,
                "holdings_cost": live_holdings_cost,
                "trades_value": Decimal("0"),
                "trades_cost": Decimal("0"),
            }

    portfolio_history = []
    for snapshot_date in sorted(by_date):
        item = by_date[snapshot_date]
        value = item["value"]
        cost = item["cost"]
        return_pct = (value - cost) / cost * Decimal("100") if cost else Decimal("0")

        h_val = item.get("holdings_value", Decimal("0"))
        h_cost = item.get("holdings_cost", Decimal("0"))
        h_pct = (h_val - h_cost) / h_cost * Decimal("100") if h_cost else Decimal("0")

        t_val = item.get("trades_value", Decimal("0"))
        t_cost = item.get("trades_cost", Decimal("0"))
        t_pct = (t_val - t_cost) / t_cost * Decimal("100") if t_cost else Decimal("0")

        portfolio_history.append(
            {
                "date": snapshot_date.isoformat(),
                "value": round(float(value), 2),
                "cost": round(float(cost), 2),
                "return_pct": round(float(return_pct), 4),
                "holdings_value": round(float(h_val), 2),
                "holdings_cost": round(float(h_cost), 2),
                "holdings_return_pct": round(float(h_pct), 4),
                "trades_value": round(float(t_val), 2),
                "trades_cost": round(float(t_cost), 2),
                "trades_return_pct": round(float(t_pct), 4),
            }
        )
    by_symbol: dict[str, dict] = {}
    total_market_value = Decimal("0")
    for holding in holding_details:
        total_market_value += holding.market_value
        entry = by_symbol.setdefault(
            holding.asset_symbol,
            {
                "asset_id": holding.asset_id,
                "holding_id": holding.id,
                "name": holding.asset_name,
                "instrument_type": holding.instrument_type,
                "market_value": Decimal("0"),
            },
        )
        entry["market_value"] += holding.market_value


    # Include open trade positions (stocks/shares in possession not yet sold)
    for trade in trades:
        if trade.status == "open":
            t_execs = executions_by_trade.get(trade.id, [])
            if t_execs:
                quote_key = (trade.symbol, trade.market)
                market_price = live_quotes.get(quote_key)
                t_pnl = compute_weighted_average_pnl(t_execs, market_price=market_price)
                if t_pnl.position_qty > Decimal("0") and t_pnl.market_value > Decimal("0"):
                    trade_name = (
                        trade.ticker.name
                        if trade.ticker and trade.ticker.name
                        else trade.symbol
                    )
                    inst_type = (trade.instrument_type or "stock").lower()
                    entry = by_symbol.setdefault(
                        trade.symbol,
                        {
                            "trade_id": trade.id,
                            "name": trade_name,
                            "instrument_type": inst_type,
                            "market_value": Decimal("0"),
                        },
                    )
                    entry["market_value"] += t_pnl.market_value
                    total_market_value += t_pnl.market_value
    sorted_symbols = sorted(
        by_symbol.items(), key=lambda item: item[1]["market_value"], reverse=True
    )
    asset_allocation = [
        {
            "symbol": symbol,
            "asset_id": entry.get("asset_id"),
            "holding_id": entry.get("holding_id"),
            "trade_id": entry.get("trade_id"),
            "name": entry["name"],
            "instrument_type": entry["instrument_type"],
            "market_value": str(entry["market_value"]),
            "weight_pct": float(
                entry["market_value"] / total_market_value * Decimal("100")
            )
            if total_market_value
            else 0.0,
        }
        for symbol, entry in sorted_symbols[:8]
    ]

    by_class: dict[str, Decimal] = defaultdict(lambda: Decimal("0"))
    for symbol, entry in by_symbol.items():
        by_class[entry["instrument_type"]] += entry["market_value"]
    asset_classes = [
        {
            "instrument_type": instrument_type,
            "market_value": str(market_value),
            "weight_pct": float(market_value / total_market_value * Decimal("100"))
            if total_market_value
            else 0.0,
        }
        for instrument_type, market_value in sorted(
            by_class.items(), key=lambda item: item[1], reverse=True
        )
    ]

    all_assets_daily_pnl = [
        point.model_dump() for point in get_all_assets_pnl_series(db, current_user.id)
    ]
    wealth_index = [
        1.0 + (pt["return_pct"] / 100.0)
        for pt in portfolio_history
        if pt.get("cost", 0) > 0
    ]
    strategy_returns = returns_from_values(wealth_index)
    risk_health = evaluate_strategy_health(strategy_returns, periods_per_year=252.0)

    return {
        "trade_count": len(trades),
        "wins": wins,
        "losses": losses,
        "breakeven": breakeven,
        "win_rate": float(win_rate),
        "profit_factor": float(profit_factor),
        "gross_wins": str(gross_wins),
        "gross_losses": str(gross_losses),
        "avg_win": str(avg_win),
        "avg_loss": str(avg_loss),
        "best_trade": trade_stat(best) if best else None,
        "worst_trade": trade_stat(worst) if worst else None,
        "top_trades": top_trades,
        "monthly_pnl": monthly_pnl,
        "weekly_pnl": weekly_pnl,
        "open_positions": open_positions,
        "realized_pnl": str(realized),
        "holding_realized_pnl": str(holding_realized),
        "holding_exits_count": holding_exits_count,
        "unrealized_pnl": str(unrealized),
        "total_pnl": str(realized + unrealized),
        "kpi_currency": kpi_currency,
        "capital_gain_tax_estimate": str(immediate_tax.quantize(Decimal("0.01"))),
        "capital_gain_tax_standard": str(immediate_tax_std.quantize(Decimal("0.01"))),
        "capital_gain_tax_gov": str(immediate_tax_gov.quantize(Decimal("0.01"))),
        "capital_gain_loss_offset": str(loss_offset.quantize(Decimal("0.01"))),
        "capital_gain_loss_standard": str(loss_offset_std.quantize(Decimal("0.01"))),
        "capital_gain_loss_gov": str(loss_offset_gov.quantize(Decimal("0.01"))),
        "capital_gain_loss_nominal": str(nominal_loss.quantize(Decimal("0.01"))),
        "capital_gain_currency": tax_currency,
        "equity_curve": equity_curve,
        "portfolio_history": portfolio_history,
        "all_assets_daily_pnl": all_assets_daily_pnl,
        "asset_allocation": asset_allocation,
        "asset_classes": asset_classes,
        "risk_metrics": risk_health.to_dict() if risk_health is not None else None,
    }