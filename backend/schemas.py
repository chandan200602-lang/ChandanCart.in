from typing import List, Optional
from pydantic import BaseModel, Field


class CategoryOut(BaseModel):
    id: str
    name: str
    icon: str
    tagline: str


class ProductOut(BaseModel):
    id: str
    name: str
    category: str
    price: int
    mrp: int
    rating: float
    reviews: int
    prime: bool
    badge: Optional[str] = None
    delivery: str
    emoji: str
    colors: List[str]
    shortTag: str
    description: str


class UserOut(BaseModel):
    id: int
    name: str
    email: str
    phone: str
    city: str
    pincode: str
    address: str


class CartItemIn(BaseModel):
    product_id: str
    qty: int = Field(default=1, ge=1)


class CartQtyUpdate(BaseModel):
    delta: Optional[int] = None
    qty: Optional[int] = None


class CartItemOut(BaseModel):
    id: str
    qty: int


class WishlistToggleIn(BaseModel):
    product_id: str


class OrderItemIn(BaseModel):
    id: str
    qty: int = Field(default=1, ge=1)


class OrderCreateIn(BaseModel):
    items: List[OrderItemIn]
    paymentMethod: str
    promoCode: Optional[str] = ""
    discountAmount: int = 0
    total: int
    address: str
    fromCart: bool = True
    isCod: bool = False


class OrderItemOut(BaseModel):
    id: str
    name: str
    price: int
    qty: int


class OrderOut(BaseModel):
    id: str
    date: str
    status: str
    stage: int
    paymentMethod: str
    txnId: str
    total: int
    address: str
    items: List[OrderItemOut]


class StoreStateOut(BaseModel):
    user: Optional[UserOut] = None
    cart: List[CartItemOut]
    wishlist: List[str]
    orders: List[OrderOut]
    city: str
    pincode: str


class LoginIn(BaseModel):
    identifier: str
    password: str


class RegisterIn(BaseModel):
    name: str = Field(min_length=2)
    phone: str
    email: str
    password: str = Field(min_length=4)


class ProfileUpdateIn(BaseModel):
    name: str
    email: str
    phone: str


class AddressUpdateIn(BaseModel):
    address: str
    city: str
    pincode: str


class LocationUpdateIn(BaseModel):
    city: Optional[str] = None
    pincode: str


class AIAssistantIn(BaseModel):
    message: str = Field(min_length=1)
