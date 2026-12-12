from contextlib import asynccontextmanager
from datetime import datetime
import os
from pathlib import Path
import random
from typing import List, Optional

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from openai import OpenAI
from sqlalchemy.orm import Session

from database import Base, SessionLocal, engine, get_db
from models import (
    CartItem,
    Category,
    Order,
    OrderItem,
    Product,
    StoreState,
    User,
    WishlistItem,
)
from schemas import (
    AIAssistantIn,
    AddressUpdateIn,
    CartItemIn,
    CartQtyUpdate,
    CategoryOut,
    LocationUpdateIn,
    LoginIn,
    OrderCreateIn,
    OrderItemOut,
    OrderOut,
    ProductOut,
    ProfileUpdateIn,
    RegisterIn,
    StoreStateOut,
    UserOut,
    WishlistToggleIn,
)
from seed_data import hash_password, seed_database

BACKEND_DIR = Path(__file__).resolve().parent
FRONTEND_DIR = BACKEND_DIR.parent / "frontend"
load_dotenv(BACKEND_DIR / ".env")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()
    yield


app = FastAPI(
    title="ChandanCart.in Backend API",
    description="FastAPI + SQLAlchemy + OpenAI backend storing ChandanCart project data.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def serialize_product(p: Product) -> ProductOut:
    return ProductOut(
        id=p.id,
        name=p.name,
        category=p.category,
        price=p.price,
        mrp=p.mrp,
        rating=p.rating,
        reviews=p.reviews,
        prime=p.prime,
        badge=p.badge,
        delivery=p.delivery,
        emoji=p.emoji,
        colors=[p.color_start, p.color_end],
        shortTag=p.short_tag,
        description=p.description,
    )


def serialize_user(u: User) -> UserOut:
    return UserOut(
        id=u.id,
        name=u.name,
        email=u.email,
        phone=u.phone,
        city=u.city,
        pincode=u.pincode,
        address=u.address,
    )


def serialize_order(o: Order) -> OrderOut:
    return OrderOut(
        id=o.id,
        date=o.date,
        status=o.status,
        stage=o.stage,
        paymentMethod=o.payment_method,
        txnId=o.txn_id,
        total=o.total,
        address=o.address,
        items=[
            OrderItemOut(id=it.product_id, name=it.name, price=it.price, qty=it.qty)
            for it in o.items
        ],
    )


def get_or_create_store_state(db: Session, session_key: str = "default") -> StoreState:
    state = db.query(StoreState).filter(StoreState.session_key == session_key).first()
    if not state:
        state = StoreState(session_key=session_key, city="Demo City", pincode="000000")
        db.add(state)
        db.commit()
        db.refresh(state)
    return state


def build_store_state(db: Session, session_key: str = "default") -> StoreStateOut:
    state = get_or_create_store_state(db, session_key)
    cart_rows = (
        db.query(CartItem)
        .filter(CartItem.session_key == session_key)
        .order_by(CartItem.id.asc())
        .all()
    )
    wish_rows = (
        db.query(WishlistItem)
        .filter(WishlistItem.session_key == session_key)
        .order_by(WishlistItem.id.asc())
        .all()
    )
    order_rows = (
        db.query(Order)
        .filter(Order.session_key == session_key)
        .order_by(Order.created_at.desc())
        .all()
    )

    return StoreStateOut(
        user=serialize_user(state.active_user) if state.active_user else None,
        cart=[{"id": c.product_id, "qty": c.qty} for c in cart_rows],
        wishlist=[w.product_id for w in wish_rows],
        orders=[serialize_order(o) for o in order_rows],
        city=state.city,
        pincode=state.pincode,
    )


def is_openai_configured() -> bool:
    key = (os.getenv("OPENAI_API_KEY") or "").strip()
    return bool(key and key != "your_openai_api_key_here")


# ==================== HEALTH & CATALOG ====================
@app.get("/api/health")
def health_check(db: Session = Depends(get_db)):
    return {
        "status": "ok",
        "database": "sqlite",
        "categories": db.query(Category).count(),
        "products": db.query(Product).count(),
        "users": db.query(User).count(),
        "orders": db.query(Order).count(),
        "openaiConfigured": is_openai_configured(),
    }


@app.get("/api/categories", response_model=List[CategoryOut])
def list_categories(db: Session = Depends(get_db)):
    rows = db.query(Category).order_by(Category.sort_order.asc()).all()
    return [
        CategoryOut(id=c.id, name=c.name, icon=c.icon, tagline=c.tagline)
        for c in rows
    ]


@app.get("/api/products", response_model=List[ProductOut])
def list_products(
    category: Optional[str] = Query(default=None),
    search: Optional[str] = Query(default=None),
    max_price: Optional[int] = Query(default=None),
    sort: Optional[str] = Query(default="featured"),
    db: Session = Depends(get_db),
):
    query = db.query(Product)
    if category and category != "all":
        query = query.filter(Product.category == category)
    if max_price is not None:
        query = query.filter(Product.price <= max_price)

    products = query.all()
    if search:
        q = search.strip().lower()
        cat_map = {c.id: c.name.lower() for c in db.query(Category).all()}
        products = [
            p
            for p in products
            if q in p.name.lower()
            or q in p.description.lower()
            or q in p.short_tag.lower()
            or q in p.category.lower()
            or q in cat_map.get(p.category, "")
        ]

    if sort == "price-asc":
        products.sort(key=lambda p: p.price)
    elif sort == "price-desc":
        products.sort(key=lambda p: p.price, reverse=True)
    elif sort == "rating-desc":
        products.sort(key=lambda p: p.rating, reverse=True)

    return [serialize_product(p) for p in products]


@app.get("/api/products/{product_id}", response_model=ProductOut)
def get_product(product_id: str, db: Session = Depends(get_db)):
    prod = db.query(Product).filter(Product.id == product_id).first()
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")
    return serialize_product(prod)


# ==================== STATE, CART, WISHLIST & LOCATION ====================
@app.get("/api/state", response_model=StoreStateOut)
def get_store_state(db: Session = Depends(get_db)):
    return build_store_state(db)


@app.post("/api/cart", response_model=StoreStateOut)
def add_to_cart(payload: CartItemIn, db: Session = Depends(get_db)):
    prod = db.query(Product).filter(Product.id == payload.product_id).first()
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")

    item = (
        db.query(CartItem)
        .filter(CartItem.session_key == "default", CartItem.product_id == payload.product_id)
        .first()
    )
    if item:
        item.qty += payload.qty
    else:
        db.add(CartItem(session_key="default", product_id=payload.product_id, qty=payload.qty))
    db.commit()
    return build_store_state(db)


@app.patch("/api/cart/{product_id}", response_model=StoreStateOut)
def update_cart_item(product_id: str, payload: CartQtyUpdate, db: Session = Depends(get_db)):
    item = (
        db.query(CartItem)
        .filter(CartItem.session_key == "default", CartItem.product_id == product_id)
        .first()
    )
    if not item:
        raise HTTPException(status_code=404, detail="Cart item not found")

    if payload.qty is not None:
        item.qty = payload.qty
    elif payload.delta is not None:
        item.qty += payload.delta

    if item.qty <= 0:
        db.delete(item)
    db.commit()
    return build_store_state(db)


@app.delete("/api/cart/{product_id}", response_model=StoreStateOut)
def remove_from_cart(product_id: str, db: Session = Depends(get_db)):
    item = (
        db.query(CartItem)
        .filter(CartItem.session_key == "default", CartItem.product_id == product_id)
        .first()
    )
    if item:
        db.delete(item)
        db.commit()
    return build_store_state(db)


@app.delete("/api/cart", response_model=StoreStateOut)
def clear_cart(db: Session = Depends(get_db)):
    db.query(CartItem).filter(CartItem.session_key == "default").delete()
    db.commit()
    return build_store_state(db)


@app.post("/api/wishlist/toggle", response_model=StoreStateOut)
def toggle_wishlist(payload: WishlistToggleIn, db: Session = Depends(get_db)):
    prod = db.query(Product).filter(Product.id == payload.product_id).first()
    if not prod:
        raise HTTPException(status_code=404, detail="Product not found")

    existing = (
        db.query(WishlistItem)
        .filter(
            WishlistItem.session_key == "default",
            WishlistItem.product_id == payload.product_id,
        )
        .first()
    )
    if existing:
        db.delete(existing)
    else:
        db.add(WishlistItem(session_key="default", product_id=payload.product_id))
    db.commit()
    return build_store_state(db)


@app.patch("/api/location", response_model=StoreStateOut)
def update_location(payload: LocationUpdateIn, db: Session = Depends(get_db)):
    state = get_or_create_store_state(db)
    state.pincode = payload.pincode.strip()
    if payload.city:
        state.city = payload.city.strip()
    if state.active_user:
        state.active_user.pincode = state.pincode
        if payload.city:
            state.active_user.city = state.city
    db.commit()
    return build_store_state(db)


# ==================== AUTH & ACCOUNT ====================
@app.post("/api/auth/login", response_model=StoreStateOut)
def login_user(payload: LoginIn, db: Session = Depends(get_db)):
    identifier = payload.identifier.strip()
    if not identifier or len(payload.password) < 4:
        raise HTTPException(status_code=400, detail="Valid identifier and password (min 4 chars) required.")

    user = (
        db.query(User)
        .filter((User.email == identifier) | (User.phone == identifier))
        .first()
    )
    if user:
        if user.password_hash != hash_password(payload.password) and not user.is_demo:
            raise HTTPException(status_code=401, detail="Invalid password for this account.")
    else:
        state = get_or_create_store_state(db)
        if "@" in identifier:
            raw_name = "".join(ch if ch.isalpha() or ch == " " else " " for ch in identifier.split("@")[0]).strip()
            display_name = (raw_name or "Shopper").capitalize()
            email = identifier
            phone = "9876543210"
        else:
            display_name = f"Shopper {identifier[-4:]}"
            email = f"{identifier}@chandancart.in"
            phone = identifier if identifier.isdigit() and len(identifier) == 10 else "9876543210"

        user = User(
            name=display_name,
            email=email,
            phone=phone,
            password_hash=hash_password(payload.password),
            city=state.city,
            pincode=state.pincode,
            address=f"MG Road, Sector 4, {state.city}",
        )
        db.add(user)
        db.flush()

    state = get_or_create_store_state(db)
    state.active_user_id = user.id
    state.city = user.city
    state.pincode = user.pincode
    db.commit()
    return build_store_state(db)


@app.post("/api/auth/register", response_model=StoreStateOut)
def register_user(payload: RegisterIn, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    if db.query(User).filter(User.email == email).first():
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    state = get_or_create_store_state(db)
    user = User(
        name=payload.name.strip(),
        email=email,
        phone=payload.phone.strip(),
        password_hash=hash_password(payload.password),
        city=state.city,
        pincode=state.pincode,
        address=f"New Residency, {state.city}",
    )
    db.add(user)
    db.flush()

    state.active_user_id = user.id
    db.commit()
    return build_store_state(db)


@app.post("/api/auth/demo-login", response_model=StoreStateOut)
def demo_login(db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == "demo@example.com").first()
    if not user:
        seed_database(db)
        user = db.query(User).filter(User.email == "demo@example.com").first()

    state = get_or_create_store_state(db)
    state.active_user_id = user.id
    state.city = user.city
    state.pincode = user.pincode
    db.commit()
    return build_store_state(db)


@app.post("/api/auth/logout", response_model=StoreStateOut)
def logout_user(db: Session = Depends(get_db)):
    state = get_or_create_store_state(db)
    state.active_user_id = None
    db.commit()
    return build_store_state(db)


@app.put("/api/account/profile", response_model=StoreStateOut)
def update_profile(payload: ProfileUpdateIn, db: Session = Depends(get_db)):
    state = get_or_create_store_state(db)
    if not state.active_user:
        raise HTTPException(status_code=401, detail="Not signed in")

    state.active_user.name = payload.name.strip() or state.active_user.name
    state.active_user.email = payload.email.strip() or state.active_user.email
    state.active_user.phone = payload.phone.strip() or state.active_user.phone
    db.commit()
    return build_store_state(db)


@app.put("/api/account/address", response_model=StoreStateOut)
def update_address(payload: AddressUpdateIn, db: Session = Depends(get_db)):
    state = get_or_create_store_state(db)
    if not state.active_user:
        raise HTTPException(status_code=401, detail="Not signed in")

    state.active_user.address = payload.address.strip()
    state.active_user.city = payload.city.strip() or state.city
    state.active_user.pincode = payload.pincode.strip() or state.pincode
    state.city = state.active_user.city
    state.pincode = state.active_user.pincode
    db.commit()
    return build_store_state(db)


# ==================== ORDERS & PAYMENT GATEWAY ====================
@app.get("/api/orders", response_model=List[OrderOut])
def list_orders(db: Session = Depends(get_db)):
    rows = (
        db.query(Order)
        .filter(Order.session_key == "default")
        .order_by(Order.created_at.desc())
        .all()
    )
    return [serialize_order(o) for o in rows]


@app.post("/api/orders", response_model=OrderOut)
def create_order(payload: OrderCreateIn, db: Session = Depends(get_db)):
    if not payload.items:
        raise HTTPException(status_code=400, detail="Order must contain at least one item.")

    state = get_or_create_store_state(db)
    order_id = f"OD-408-{random.randint(1000000, 9999999)}"
    txn_id = f"TXN{random.randint(100000000, 999999999)}"
    today_str = datetime.now().strftime("%d %b %Y")

    order_items: List[OrderItem] = []
    computed_subtotal = 0
    for item_in in payload.items:
        prod = db.query(Product).filter(Product.id == item_in.id).first()
        if not prod:
            raise HTTPException(status_code=404, detail=f"Product {item_in.id} not found")
        computed_subtotal += prod.price * item_in.qty
        order_items.append(
            OrderItem(
                product_id=prod.id,
                name=prod.name,
                price=prod.price,
                qty=item_in.qty,
            )
        )

    delivery_fee = 0 if computed_subtotal >= 499 else 40
    computed_total = max(0, computed_subtotal + delivery_fee - max(0, payload.discountAmount))

    order = Order(
        id=order_id,
        session_key="default",
        user_id=state.active_user_id,
        date=today_str,
        status="Order Confirmed (COD)" if payload.isCod else "Paid & Placed",
        stage=1,
        payment_method=payload.paymentMethod,
        txn_id=txn_id,
        promo_code=payload.promoCode or "",
        discount_amount=payload.discountAmount,
        total=computed_total if payload.total <= 0 else payload.total,
        address=payload.address,
        items=order_items,
    )
    db.add(order)

    if payload.fromCart:
        db.query(CartItem).filter(CartItem.session_key == "default").delete()

    db.commit()
    db.refresh(order)
    return serialize_order(order)


# ==================== OPENAI SHOPPING ASSISTANT ====================
@app.post("/api/ai/assistant")
def ai_shopping_assistant(payload: AIAssistantIn, db: Session = Depends(get_db)):
    products = db.query(Product).all()
    query_words = [w for w in payload.message.lower().split() if len(w) > 2]

    matched = [
        p
        for p in products
        if any(
            w in p.name.lower() or w in p.category.lower() or w in p.description.lower()
            for w in query_words
        )
    ][:5]
    if not matched:
        matched = sorted(products, key=lambda p: p.rating, reverse=True)[:4]

    catalog_summary = "\n".join(
        f"- [{p.id}] {p.name} | ₹{p.price} (MRP ₹{p.mrp}) | Rating {p.rating} | {p.short_tag}"
        for p in products[:25]
    )

    if is_openai_configured():
        try:
            client = OpenAI(api_key=os.getenv("OPENAI_API_KEY"))
            model_name = os.getenv("OPENAI_MODEL", "gpt-4o-mini")
            response = client.chat.completions.create(
                model=model_name,
                messages=[
                    {
                        "role": "system",
                        "content": (
                            "You are ChandanCart.in AI Shopping Assistant. Recommend matching products from the catalog "
                            "with prices in Indian Rupees (₹). Keep answers concise and helpful.\n\nCatalog:\n"
                            + catalog_summary
                        ),
                    },
                    {"role": "user", "content": payload.message},
                ],
                max_tokens=300,
            )
            reply = response.choices[0].message.content
            return {
                "provider": "openai",
                "model": model_name,
                "reply": reply,
                "suggestions": [serialize_product(p) for p in matched],
            }
        except Exception as exc:
            return {
                "provider": "catalog-fallback",
                "error": str(exc),
                "reply": "OpenAI request failed; here are top matching products from the ChandanCart backend catalog.",
                "suggestions": [serialize_product(p) for p in matched],
            }

    return {
        "provider": "catalog-fallback",
        "reply": (
            "OPENAI_API_KEY is not configured in backend/.env yet. "
            "Showing matching products directly from the SQLAlchemy database."
        ),
        "suggestions": [serialize_product(p) for p in matched],
    }


# ==================== STATIC FRONTEND SERVING ====================
@app.get("/")
def serve_index():
    return FileResponse(FRONTEND_DIR / "index.html")


@app.get("/styles.css")
def serve_styles():
    return FileResponse(FRONTEND_DIR / "styles.css")


@app.get("/data.js")
def serve_data_js():
    return FileResponse(FRONTEND_DIR / "data.js")


@app.get("/app.js")
def serve_app_js():
    return FileResponse(FRONTEND_DIR / "app.js")
