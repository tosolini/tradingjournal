from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.deps import get_current_user
from app.models import User
from app.services.dashboard_kpis import compute_dashboard_kpis

router = APIRouter(prefix="/api/dashboard", tags=["dashboard"])


@router.get("/kpis")
def dashboard_kpis(
    db: Session = Depends(get_db), current_user: User = Depends(get_current_user)
):
    return compute_dashboard_kpis(db, current_user)
