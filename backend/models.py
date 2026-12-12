from datetime import datetime, timezone
from sqlalchemy import Boolean, Column, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import relationship

from database import Base


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class Category(Base):
    __tablename__ = "categories"

    id = Column(String(50), primary_key=True, index=True)
    name = Column(String(120), nullable=False)
    icon = Column(String(20), nullable=False, default="🛍️")
    tagline = Column(String(255), nullable=False, default="")
    sort_order = Column(Integer, nullable=False, default=0)


class Product(Base):
    __tablename__ = "products"

    id = Column(String(50), primary_key=True, index=True)
    name = Column(String(255), nullable=False)
    category = Column(String(50), ForeignKey("categories.id"), nullable=False, index=True)
    price = Column(Integer, nullable=False)
    mrp = Column(Integer, nullable=False)
    rating = Column(Float, nullable=False, default=4.5)
    reviews = Column(Integer, nullable=False, default=0)
    prime = Column(Boolean, nullable=False, default=True)
    badge = Column(String(100), nullable=True)
    delivery = Column(String(120), nullable=False, default="FREE Delivery Tomorrow")
    emoji = Column(String(20), nullable=False, default="🛍️")
    color_start = Column(String(30), nullable=False, default="#e0f2fe")
    color_end = Column(String(30), nullable=False, default="#0284c7")
    short_tag = Column(String(150), nullable=False, default="")
    description = Column(Text, nullable=False, default="")


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, autoincrement=True)
    name = Column(String(120), nullable=False)
    email = Column(String(160), unique=True, nullable=False, index=True)
    phone = Column(String(30), nullable=False, default="")
    password_hash = Column(String(128), nullable=False)
    city = Column(String(100), nullable=False, default="Demo City")
    pincode = Column(String(20), nullable=False, default="000000")
    address = Column(String(300), nullable=False, default="")
    is_demo = Column(Boolean, nullable=False, default=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)


class StoreState(Base):
    __tablename__ = "store_states"

    session_key = Column(String(64), primary_key=True, default="default")
    active_user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    city = Column(String(100), nullable=False, default="Demo City")
    pincode = Column(String(20), nullable=False, default="000000")
    updated_at = Column(DateTime(timezone=True), default=utc_now, onupdate=utc_now, nullable=False)

    active_user = relationship("User")


class CartItem(Base):
    __tablename__ = "cart_items"

    id = Column(Integer, primary_key=True, autoincrement=True)
    session_key = Column(String(64), nullable=False, default="default", index=True)
    product_id = Column(String(50), ForeignKey("products.id"), nullable=False)
    qty = Column(Integer, nullable=False, default=1)

    product = relationship("Product")


class WishlistItem(Base):
    __tablename__ = "wishlist_items"

    id = Column(Integer, primary_key=True, autoincrement=True)
    session_key = Column(String(64), nullable=False, default="default", index=True)
    product_id = Column(String(50), ForeignKey("products.id"), nullable=False)

    product = relationship("Product")


class Order(Base):
    __tablename__ = "orders"

    id = Column(String(64), primary_key=True, index=True)
    session_key = Column(String(64), nullable=False, default="default", index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    date = Column(String(40), nullable=False)
    status = Column(String(80), nullable=False)
    stage = Column(Integer, nullable=False, default=1)
    payment_method = Column(String(120), nullable=False)
    txn_id = Column(String(64), nullable=False)
    promo_code = Column(String(40), nullable=True)
    discount_amount = Column(Integer, nullable=False, default=0)
    total = Column(Integer, nullable=False)
    address = Column(String(350), nullable=False)
    created_at = Column(DateTime(timezone=True), default=utc_now, nullable=False)

    items = relationship("OrderItem", back_populates="order", cascade="all, delete-orphan")


class OrderItem(Base):
    __tablename__ = "order_items"

    id = Column(Integer, primary_key=True, autoincrement=True)
    order_id = Column(String(64), ForeignKey("orders.id"), nullable=False)
    product_id = Column(String(50), ForeignKey("products.id"), nullable=False)
    name = Column(String(255), nullable=False)
    price = Column(Integer, nullable=False)
    qty = Column(Integer, nullable=False, default=1)

    order = relationship("Order", back_populates="items")
    product = relationship("Product")
