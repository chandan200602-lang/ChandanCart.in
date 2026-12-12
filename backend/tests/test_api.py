import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_DIR))

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from database import Base, get_db
from main import app
from seed_data import seed_database


@pytest.fixture
def client():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    TestingSessionLocal = sessionmaker(
        autocommit=False,
        autoflush=False,
        bind=engine,
    )

    Base.metadata.create_all(bind=engine)

    db = TestingSessionLocal()
    try:
        seed_database(db)
    finally:
        db.close()

    def override_get_db():
        test_db = TestingSessionLocal()
        try:
            yield test_db
        finally:
            test_db.close()

    app.dependency_overrides[get_db] = override_get_db

    # Do not enter TestClient context manager:
    # this prevents the application's production-database lifespan.
    test_client = TestClient(app)

    yield test_client

    test_client.close()
    app.dependency_overrides.clear()
    Base.metadata.drop_all(bind=engine)
    engine.dispose()


def get_product_id(client):
    response = client.get("/api/products")
    assert response.status_code == 200
    products = response.json()
    assert len(products) > 0
    return products[0]["id"]


# ================= HEALTH & CATALOG =================

def test_health_api(client):
    response = client.get("/api/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_categories_api(client):
    response = client.get("/api/categories")
    assert response.status_code == 200
    assert isinstance(response.json(), list)
    assert len(response.json()) > 0


def test_products_api(client):
    response = client.get("/api/products")
    assert response.status_code == 200
    assert isinstance(response.json(), list)
    assert len(response.json()) > 0


def test_product_search(client):
    product_id = get_product_id(client)
    response = client.get("/api/products")
    product = next(p for p in response.json() if p["id"] == product_id)

    response = client.get(
        "/api/products",
        params={"search": product["name"]}
    )
    assert response.status_code == 200
    assert any(p["id"] == product_id for p in response.json())


def test_product_sort_price_ascending(client):
    response = client.get(
        "/api/products",
        params={"sort": "price-asc"}
    )
    assert response.status_code == 200

    prices = [p["price"] for p in response.json()]
    assert prices == sorted(prices)


def test_product_not_found(client):
    response = client.get("/api/products/invalid-product-id")
    assert response.status_code == 404


# ================= CART =================

def test_add_to_cart(client):
    product_id = get_product_id(client)

    response = client.post(
        "/api/cart",
        json={"product_id": product_id, "qty": 2}
    )

    assert response.status_code == 200
    assert any(
        item["id"] == product_id and item["qty"] == 2
        for item in response.json()["cart"]
    )


def test_cart_add_same_product_increases_quantity(client):
    product_id = get_product_id(client)

    client.post("/api/cart", json={"product_id": product_id, "qty": 2})
    response = client.post(
        "/api/cart",
        json={"product_id": product_id, "qty": 3}
    )

    assert response.status_code == 200
    item = next(
        x for x in response.json()["cart"]
        if x["id"] == product_id
    )
    assert item["qty"] == 5


def test_cart_update_quantity(client):
    product_id = get_product_id(client)

    client.post("/api/cart", json={"product_id": product_id, "qty": 1})

    response = client.patch(
        f"/api/cart/{product_id}",
        json={"qty": 4}
    )

    assert response.status_code == 200
    item = next(
        x for x in response.json()["cart"]
        if x["id"] == product_id
    )
    assert item["qty"] == 4


def test_cart_remove_item(client):
    product_id = get_product_id(client)

    client.post("/api/cart", json={"product_id": product_id})

    response = client.delete(f"/api/cart/{product_id}")

    assert response.status_code == 200
    assert all(
        x["id"] != product_id
        for x in response.json()["cart"]
    )


def test_clear_cart(client):
    product_id = get_product_id(client)

    client.post("/api/cart", json={"product_id": product_id})

    response = client.delete("/api/cart")

    assert response.status_code == 200
    assert response.json()["cart"] == []


def test_add_invalid_product_to_cart(client):
    response = client.post(
        "/api/cart",
        json={"product_id": "invalid-product"}
    )
    assert response.status_code == 404


def test_update_missing_cart_item(client):
    response = client.patch(
        "/api/cart/invalid-product",
        json={"qty": 2}
    )
    assert response.status_code == 404


# ================= WISHLIST =================

def test_add_to_wishlist(client):
    product_id = get_product_id(client)
    before = client.get("/api/state").json()["wishlist"]

    response = client.post(
        "/api/wishlist/toggle",
        json={"product_id": product_id}
    )

    assert response.status_code == 200
    wishlist = response.json()["wishlist"]

    if product_id in before:
        assert product_id not in wishlist
    else:
        assert product_id in wishlist


def test_remove_from_wishlist(client):
    product_id = get_product_id(client)
    before = client.get("/api/state").json()["wishlist"]

    if product_id not in before:
        client.post(
            "/api/wishlist/toggle",
            json={"product_id": product_id}
        )

    response = client.post(
        "/api/wishlist/toggle",
        json={"product_id": product_id}
    )

    assert response.status_code == 200
    assert product_id not in response.json()["wishlist"]


def test_invalid_wishlist_product(client):
    response = client.post(
        "/api/wishlist/toggle",
        json={"product_id": "invalid-product"}
    )
    assert response.status_code == 404


# ================= LOCATION & STATE =================

def test_store_state_api(client):
    response = client.get("/api/state")

    assert response.status_code == 200
    data = response.json()

    assert "cart" in data
    assert "wishlist" in data
    assert "orders" in data
    assert "city" in data
    assert "pincode" in data


def test_update_location(client):
    response = client.patch(
        "/api/location",
        json={"city": "Patna", "pincode": "800001"}
    )

    assert response.status_code == 200
    assert response.json()["city"] == "Patna"
    assert response.json()["pincode"] == "800001"


# ================= AUTHENTICATION =================

def test_register_user(client):
    response = client.post(
        "/api/auth/register",
        json={
            "name": "Test User",
            "email": "test@example.com",
            "phone": "9876543210",
            "password": "test1234"
        }
    )

    assert response.status_code == 200
    assert response.json()["user"]["email"] == "test@example.com"


def test_duplicate_registration(client):
    payload = {
        "name": "Test User",
        "email": "test@example.com",
        "phone": "9876543210",
        "password": "test1234"
    }

    client.post("/api/auth/register", json=payload)
    response = client.post("/api/auth/register", json=payload)

    assert response.status_code == 409


def test_login_user(client):
    client.post(
        "/api/auth/register",
        json={
            "name": "Test User",
            "email": "test@example.com",
            "phone": "9876543210",
            "password": "test1234"
        }
    )

    response = client.post(
        "/api/auth/login",
        json={
            "identifier": "test@example.com",
            "password": "test1234"
        }
    )

    assert response.status_code == 200
    assert response.json()["user"]["email"] == "test@example.com"


def test_login_wrong_password(client):
    client.post(
        "/api/auth/register",
        json={
            "name": "Test User",
            "email": "test@example.com",
            "phone": "9876543210",
            "password": "test1234"
        }
    )

    response = client.post(
        "/api/auth/login",
        json={
            "identifier": "test@example.com",
            "password": "wrongpassword"
        }
    )

    assert response.status_code == 401


def test_demo_login(client):
    response = client.post("/api/auth/demo-login")

    assert response.status_code == 200
    assert response.json()["user"] is not None


def test_logout(client):
    client.post("/api/auth/demo-login")

    response = client.post("/api/auth/logout")

    assert response.status_code == 200
    assert response.json()["user"] is None


# ================= ACCOUNT =================

def test_profile_requires_login(client):
    response = client.put(
        "/api/account/profile",
        json={
            "name": "Updated User",
            "email": "updated@example.com",
            "phone": "9876543210"
        }
    )

    assert response.status_code == 401


def test_update_profile(client):
    client.post("/api/auth/demo-login")

    response = client.put(
        "/api/account/profile",
        json={
            "name": "Updated User",
            "email": "updated@example.com",
            "phone": "9876543210"
        }
    )

    assert response.status_code == 200
    assert response.json()["user"]["name"] == "Updated User"


def test_update_address(client):
    client.post("/api/auth/demo-login")

    response = client.put(
        "/api/account/address",
        json={
            "address": "Main Road",
            "city": "Patna",
            "pincode": "800001"
        }
    )

    assert response.status_code == 200
    assert response.json()["user"]["address"] == "Main Road"


# ================= ORDERS =================

def test_create_order(client):
    product_id = get_product_id(client)

    response = client.post(
        "/api/orders",
        json={
            "items": [{"id": product_id, "qty": 1}],
            "paymentMethod": "Cash on Delivery",
            "promoCode": "",
            "discountAmount": 0,
            "total": 0,
            "address": "Patna, Bihar",
            "fromCart": False,
            "isCod": True
        }
    )

    assert response.status_code == 200
    data = response.json()

    assert data["id"].startswith("OD-408-")
    assert len(data["items"]) == 1
    assert data["items"][0]["id"] == product_id
    assert data["total"] > 0


def test_empty_order_rejected(client):
    response = client.post(
        "/api/orders",
        json={
            "items": [],
            "paymentMethod": "COD",
            "total": 0,
            "address": "Patna"
        }
    )

    assert response.status_code == 400


def test_invalid_product_order(client):
    response = client.post(
        "/api/orders",
        json={
            "items": [{"id": "invalid-product", "qty": 1}],
            "paymentMethod": "COD",
            "total": 0,
            "address": "Patna"
        }
    )

    assert response.status_code == 404


def test_list_orders(client):
    response = client.get("/api/orders")

    assert response.status_code == 200
    assert isinstance(response.json(), list)


# ================= FRONTEND =================

def test_homepage(client):
    response = client.get("/")
    assert response.status_code == 200


def test_stylesheet(client):
    response = client.get("/styles.css")
    assert response.status_code == 200


def test_javascript_file(client):
    response = client.get("/app.js")
    assert response.status_code == 200

# ============== SECURITY & VALIDATION TESTS ==============

def test_profile_without_login(client):
    response = client.put(
        "/api/account/profile",
        json={
            "name": "Test User",
            "email": "test@example.com",
            "phone": "9876543210"
        }
    )
    assert response.status_code == 401


def test_address_without_login(client):
    response = client.put(
        "/api/account/address",
        json={
            "address": "Main Road",
            "city": "Patna",
            "pincode": "800001"
        }
    )
    assert response.status_code == 401


def test_register_short_name_rejected(client):
    response = client.post(
        "/api/auth/register",
        json={
            "name": "A",
            "email": "shortname@example.com",
            "phone": "9876543210",
            "password": "test1234"
        }
    )
    assert response.status_code == 422


def test_register_short_password_rejected(client):
    response = client.post(
        "/api/auth/register",
        json={
            "name": "Test User",
            "email": "shortpass@example.com",
            "phone": "9876543210",
            "password": "123"
        }
    )
    assert response.status_code == 422


def test_cart_zero_quantity_rejected(client):
    product_id = get_product_id(client)

    response = client.post(
        "/api/cart",
        json={
            "product_id": product_id,
            "qty": 0
        }
    )
    assert response.status_code == 422


def test_order_zero_quantity_rejected(client):
    product_id = get_product_id(client)

    response = client.post(
        "/api/orders",
        json={
            "items": [{"id": product_id, "qty": 0}],
            "paymentMethod": "COD",
            "total": 0,
            "address": "Patna"
        }
    )
    assert response.status_code == 422


def test_location_missing_pincode_rejected(client):
    response = client.patch(
        "/api/location",
        json={"city": "Patna"}
    )
    assert response.status_code == 422


def test_empty_ai_message_rejected(client):
    response = client.post(
        "/api/ai/assistant",
        json={"message": ""}
    )
    assert response.status_code == 422


def test_sql_injection_like_search_input(client):
    response = client.get(
        "/api/products",
        params={"search": "' OR 1=1 --"}
    )
    assert response.status_code == 200
    assert isinstance(response.json(), list)


def test_html_script_like_search_input(client):
    response = client.get(
        "/api/products",
        params={"search": "<script>alert(1)</script>"}
    )
    assert response.status_code == 200
    assert isinstance(response.json(), list)


def test_malformed_json_rejected(client):
    response = client.post(
        "/api/auth/register",
        content="{invalid-json",
        headers={"Content-Type": "application/json"}
    )
    assert response.status_code == 422


# ============== DATABASE & API INTEGRATION TESTS ==============

def test_cart_data_persists_across_requests(client):
    product_id = get_product_id(client)

    add_response = client.post(
        "/api/cart",
        json={"product_id": product_id, "qty": 3}
    )
    assert add_response.status_code == 200

    state_response = client.get("/api/state")
    assert state_response.status_code == 200

    cart_item = next(
        item for item in state_response.json()["cart"]
        if item["id"] == product_id
    )
    assert cart_item["qty"] == 3


def test_order_persists_across_requests(client):
    product_id = get_product_id(client)

    create_response = client.post(
        "/api/orders",
        json={
            "items": [{"id": product_id, "qty": 1}],
            "paymentMethod": "Cash on Delivery",
            "promoCode": "",
            "discountAmount": 0,
            "total": 0,
            "address": "Patna, Bihar",
            "fromCart": False,
            "isCod": True
        }
    )

    assert create_response.status_code == 200
    order_id = create_response.json()["id"]

    orders_response = client.get("/api/orders")
    assert orders_response.status_code == 200

    saved_order_ids = [
        order.get("id") for order in orders_response.json()
    ]
    assert order_id in saved_order_ids


def test_user_can_login_again_after_logout(client):
    register_response = client.post(
        "/api/auth/register",
        json={
            "name": "Database Test",
            "email": "database@example.com",
            "phone": "9876543210",
            "password": "test1234"
        }
    )
    assert register_response.status_code == 200

    logout_response = client.post("/api/auth/logout")
    assert logout_response.status_code == 200

    login_response = client.post(
        "/api/auth/login",
        json={
            "identifier": "database@example.com",
            "password": "test1234"
        }
    )

    assert login_response.status_code == 200
    assert login_response.json()["user"]["email"] == "database@example.com"


def test_location_persists_across_requests(client):
    update_response = client.patch(
        "/api/location",
        json={"city": "Patna", "pincode": "800001"}
    )
    assert update_response.status_code == 200

    state_response = client.get("/api/state")
    assert state_response.status_code == 200

    data = state_response.json()
    assert data["city"] == "Patna"
    assert data["pincode"] == "800001"

