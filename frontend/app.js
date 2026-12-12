// ChandanCart.in Interactive Storefront, Account, Buy Dashboard & Payment Gateway

const STORAGE_KEY = 'chandan_cart0_state_v1';
const API_BASE =
  window.location.protocol.startsWith('http') && window.location.port === '8000'
    ? ''
    : 'http://127.0.0.1:8000';

async function apiRequest(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const errData = await res.json();
      if (errData && errData.detail) detail = errData.detail;
    } catch (_) {
      // ignore parse errors
    }
    throw new Error(detail);
  }
  return res.json();
}

function hydrateOrder(order) {
  return {
    ...order,
    items: (order.items || []).map((item) => ({
      ...item,
      image: item.image || getProduct(item.id)?.image || ''
    }))
  };
}

function applyBackendState(nextState) {
  state = {
    user: nextState.user || null,
    registeredUsers: state.registeredUsers || [],
    cart: nextState.cart || [],
    wishlist: nextState.wishlist || [],
    orders: (nextState.orders || []).map(hydrateOrder),
    city: nextState.city || 'Demo City',
    pincode: nextState.pincode || '000000'
  };
  saveState();
  updateHeaderUI();
  renderCartDrawer();
  if (currentView === 'home') renderHomeView();
  if (currentView === 'categories') renderCategoriesView();
  if (currentView === 'account') renderAccountView();
  if (currentView === 'dashboard') renderDashboardView();
}

async function syncFromBackend() {
  try {
    const [categoriesData, productsData, stateData] = await Promise.all([
      apiRequest('/api/categories'),
      apiRequest('/api/products'),
      apiRequest('/api/state')
    ]);
    if (Array.isArray(categoriesData) && categoriesData.length > 0) {
      CATEGORIES = categoriesData;
    }
    if (Array.isArray(productsData) && productsData.length > 0) {
      PRODUCTS = productsData.map(hydrateProduct);
    }
    document.getElementById('drawer-category-list').innerHTML = CATEGORIES.map(
      (cat) => `
        <button class="drawer-link" data-view="categories" data-category="${cat.id}" type="button">
          ${cat.icon} ${cat.name}
        </button>
      `
    ).join('');
    applyBackendState(stateData);
  } catch (err) {
    console.warn('Backend sync unavailable, using cached state:', err);
  }
}

const DEFAULT_ORDERS = [
  {
    id: 'DEMO-ORDER-001',
    date: '06 Dec 2026',
    status: 'Out for Delivery',
    stage: 3,
    paymentMethod: 'UPI (Google Pay)',
    txnId: 'DEMO-TXN-001',
    total: 7999,
    address: 'Demo User, Demo City',
    items: [
      { id: 'p109', name: 'Philips Digital Air Fryer HD9252/90 (4.1L)', price: 7999, qty: 1, image: PRODUCTS.find(p => p.id === 'p109').image }
    ]
  },
  {
    id: 'DEMO-ORDER-002',
    date: '28 Nov 2026',
    status: 'Delivered',
    stage: 4,
    paymentMethod: 'HDFC Credit Card',
    txnId: 'DEMO-TXN-002',
    total: 1848,
    address: 'Demo User, Demo City',
    items: [
      { id: 'p105', name: 'boAt Airdopes 141 ANC TWS Earbuds', price: 1399, qty: 1, image: PRODUCTS.find(p => p.id === 'p105').image },
      { id: 'p112', name: 'Atomic Habits by James Clear (Paperback)', price: 449, qty: 1, image: PRODUCTS.find(p => p.id === 'p112').image }
    ]
  }
];

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    // ignore storage errors
  }
  return {
    user: null, // { name, email, phone, city, pincode, address }
    registeredUsers: [],
    cart: [
      { id: 'p105', qty: 1 },
      { id: 'p112', qty: 1 }
    ],
    wishlist: ['p101', 'p103'],
    orders: DEFAULT_ORDERS,
    city: 'Demo City',
    pincode: '000000'
  };
}

let state = loadState();
let currentView = 'home';
let activeCategory = 'all';
let homeQuickFilter = 'all';
let searchQuery = '';
let maxPriceFilter = 80000;
let sortMode = 'featured';
let heroIndex = 0;

// Checkout session state
let checkoutContext = {
  items: [], // [{ id, qty }]
  fromCart: true,
  paymentMethod: 'upi',
  upiApp: 'Google Pay',
  promoCode: '',
  discountAmount: 0
};

function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    // ignore
  }
}

function getProduct(id) {
  return PRODUCTS.find((p) => p.id === id);
}

function showToast(message) {
  const container = document.getElementById('toast-container');
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), 3000);
}

// ==================== NAVIGATION & VIEW SWITCHING ====================
function navigateTo(view, options = {}) {
  currentView = view;
  if (options.category !== undefined) {
    activeCategory = options.category;
  }

  document.querySelectorAll('.page-view').forEach((el) => el.classList.remove('active'));
  const target = document.getElementById(`view-${view}`);
  if (target) target.classList.add('active');

  document.querySelectorAll('.subnav-btn').forEach((btn) => {
    const btnView = btn.dataset.view;
    const btnCat = btn.dataset.category;
    const isMatch =
      btnView === view &&
      (view !== 'categories' || btnCat === activeCategory || (!btnCat && activeCategory === 'all'));
    btn.classList.toggle('active', Boolean(isMatch));
  });

  if (view === 'categories') renderCategoriesView();
  if (view === 'account') renderAccountView();
  if (view === 'dashboard') renderDashboardView();
  if (view === 'home') renderHomeView();

  closeDrawer();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function updateHeaderUI() {
  const greeting = document.getElementById('nav-greeting');
  const drawerName = document.getElementById('drawer-user-name');
  const subnavLogin = document.getElementById('subnav-login-btn');
  const cityEl = document.getElementById('header-user-city');
  const pinEl = document.getElementById('header-pincode');

  if (state.user) {
    const firstName = state.user.name.split(' ')[0];
    greeting.textContent = `Hello, ${firstName}`;
    drawerName.textContent = state.user.name;
    subnavLogin.textContent = 'Switch Account';
    cityEl.textContent = firstName;
    pinEl.textContent = `${state.user.city || state.city} ${state.user.pincode || state.pincode}`;
  } else {
    greeting.textContent = 'Hello, sign in';
    drawerName.textContent = 'Guest';
    subnavLogin.textContent = 'Login';
    cityEl.textContent = 'India';
    pinEl.textContent = `${state.city} ${state.pincode}`;
  }

  const totalQty = state.cart.reduce((sum, item) => sum + item.qty, 0);
  document.getElementById('cart-count').textContent = totalQty;
  const dashCartCount = document.getElementById('dash-cart-count');
  if (dashCartCount) dashCartCount.textContent = totalQty;
}

// ==================== PRODUCT CARD TEMPLATE ====================
function createProductCardHTML(product) {
  const off = calcDiscount(product.price, product.mrp);
  const inWish = state.wishlist.includes(product.id);
  const fullStars = '★'.repeat(Math.floor(product.rating));
  const emptyStars = '☆'.repeat(5 - Math.floor(product.rating));

  return `
    <article class="product-card">
      ${product.badge ? `<span class="product-badge">${product.badge}</span>` : ''}
      <button class="wishlist-btn" data-wish="${product.id}" title="Save to Wishlist" type="button">
        ${inWish ? '❤️' : '🤍'}
      </button>
      <button class="product-img-btn" data-inspect="${product.id}" type="button">
        <img src="${product.image}" alt="${product.name}" loading="lazy" />
      </button>
      <div class="product-title" data-inspect="${product.id}">${product.name}</div>
      <div class="product-rating">
        <span class="stars">${fullStars}${emptyStars}</span>
        <span>${product.rating}</span>
        <span class="reviews-count">(${product.reviews.toLocaleString('en-IN')})</span>
      </div>
      <div class="price-block">
        <span class="price-rupee">${formatINR(product.price)}</span>
        <span class="price-mrp">${formatINR(product.mrp)}</span>
        ${off > 0 ? `<span class="price-off">(${off}% off)</span>` : ''}
      </div>
      <div class="delivery-line">
        ${product.prime ? '<span class="prime-tag">✓ Prime</span> • ' : ''}${product.delivery}
      </div>
      <div class="product-actions">
        <button class="btn-amz-primary" data-add-cart="${product.id}" type="button">Add to Cart</button>
        <button class="btn-amz-buy" data-buy-now="${product.id}" type="button">Buy Now</button>
      </div>
    </article>
  `;
}

// ==================== HOME VIEW ====================
function renderHomeView() {
  const catGrid = document.getElementById('home-category-cards');
  catGrid.innerHTML = CATEGORIES.filter((c) => c.id !== 'all')
    .map(
      (cat) => `
      <button class="cat-card" data-view="categories" data-category="${cat.id}" type="button">
        <span class="cat-card-icon">${cat.icon}</span>
        <span class="cat-card-title">${cat.name}</span>
        <span class="cat-card-sub">${cat.tagline}</span>
        <span class="cat-card-cta">Explore in ₹ ›</span>
      </button>
    `
    )
    .join('');

  const pills = document.getElementById('home-quick-pills');
  pills.innerHTML = CATEGORIES.map(
    (cat) => `
      <button class="pill-btn ${homeQuickFilter === cat.id ? 'active' : ''}" data-home-pill="${cat.id}" type="button">
        ${cat.icon} ${cat.name}
      </button>
    `
  ).join('');

  const filtered =
    homeQuickFilter === 'all'
      ? PRODUCTS
      : PRODUCTS.filter((p) => p.category === homeQuickFilter);

  document.getElementById('home-products-grid').innerHTML = filtered.map(createProductCardHTML).join('');
}

// ==================== CATEGORIES VIEW ====================
function renderCategoriesView() {
  const catObj = CATEGORIES.find((c) => c.id === activeCategory) || CATEGORIES[0];
  document.getElementById('cat-page-title').textContent = searchQuery
    ? `Search results for "${searchQuery}"`
    : `${catObj.icon} ${catObj.name}`;
  document.getElementById('cat-page-subtitle').textContent =
    `${catObj.tagline} • All prices shown in Indian Rupees (₹)`;

  const tabsBar = document.getElementById('category-tabs-bar');
  tabsBar.innerHTML = CATEGORIES.map(
    (cat) => `
      <button class="cat-tab ${activeCategory === cat.id ? 'active' : ''}" data-cat-tab="${cat.id}" type="button">
        ${cat.icon} ${cat.name}
      </button>
    `
  ).join('');

  let list = PRODUCTS.filter((p) => {
    const matchCat = activeCategory === 'all' || p.category === activeCategory;
    const matchPrice = p.price <= maxPriceFilter;
    const q = searchQuery.trim().toLowerCase();
    const catName = (CATEGORIES.find((c) => c.id === p.category)?.name || '').toLowerCase();
    const matchQuery =
      !q ||
      p.name.toLowerCase().includes(q) ||
      p.description.toLowerCase().includes(q) ||
      (p.shortTag && p.shortTag.toLowerCase().includes(q)) ||
      p.category.toLowerCase().includes(q) ||
      catName.includes(q);
    return matchCat && matchPrice && matchQuery;
  });

  if (sortMode === 'price-asc') list = [...list].sort((a, b) => a.price - b.price);
  if (sortMode === 'price-desc') list = [...list].sort((a, b) => b.price - a.price);
  if (sortMode === 'rating-desc') list = [...list].sort((a, b) => b.rating - a.rating);

  document.getElementById('category-results-meta').textContent =
    `Showing ${list.length} product(s) up to ${formatINR(maxPriceFilter)}${searchQuery ? ` matching "${searchQuery}"` : ''}`;

  const grid = document.getElementById('category-products-grid');
  if (list.length === 0) {
    grid.innerHTML = `
      <div class="panel-card" style="grid-column: 1 / -1; text-align:center; padding: 36px;">
        <h3>No products found</h3>
        <p style="color:var(--text-muted); margin: 8px 0 14px;">Try clearing your search or increasing the max price slider.</p>
        <button class="btn-amz-primary" id="btn-reset-filters" type="button">Reset Filters</button>
      </div>
    `;
    const resetBtn = document.getElementById('btn-reset-filters');
    if (resetBtn) {
      resetBtn.addEventListener('click', () => {
        searchQuery = '';
        activeCategory = 'all';
        maxPriceFilter = 80000;
        document.getElementById('search-input').value = '';
        document.getElementById('price-filter-range').value = 80000;
        document.getElementById('price-filter-label').textContent = formatINR(80000);
        renderCategoriesView();
      });
    }
    return;
  }

  grid.innerHTML = list.map(createProductCardHTML).join('');
}

// ==================== CART MANAGEMENT ====================
async function addToCart(productId, qty = 1) {
  const prod = getProduct(productId);
  try {
    const nextState = await apiRequest('/api/cart', {
      method: 'POST',
      body: JSON.stringify({ product_id: productId, qty })
    });
    applyBackendState(nextState);
  } catch (err) {
    const existing = state.cart.find((item) => item.id === productId);
    if (existing) {
      existing.qty += qty;
    } else {
      state.cart.push({ id: productId, qty });
    }
    saveState();
    updateHeaderUI();
    renderCartDrawer();
  }
  if (prod) {
    showToast(`Added "${prod.name.slice(0, 32)}..." to Cart (${formatINR(prod.price)})`);
  }
}

async function updateCartQty(productId, delta) {
  try {
    const nextState = await apiRequest(`/api/cart/${encodeURIComponent(productId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ delta })
    });
    applyBackendState(nextState);
  } catch (err) {
    const item = state.cart.find((i) => i.id === productId);
    if (!item) return;
    item.qty += delta;
    if (item.qty <= 0) {
      state.cart = state.cart.filter((i) => i.id !== productId);
    }
    saveState();
    updateHeaderUI();
    renderCartDrawer();
    if (currentView === 'dashboard') renderDashboardView();
  }
}

async function removeFromCart(productId) {
  try {
    const nextState = await apiRequest(`/api/cart/${encodeURIComponent(productId)}`, {
      method: 'DELETE'
    });
    applyBackendState(nextState);
  } catch (err) {
    state.cart = state.cart.filter((i) => i.id !== productId);
    saveState();
    updateHeaderUI();
    renderCartDrawer();
    if (currentView === 'dashboard') renderDashboardView();
  }
}

function getCartTotals(items = state.cart) {
  let subtotal = 0;
  let qty = 0;
  items.forEach((ci) => {
    const p = getProduct(ci.id);
    if (p) {
      subtotal += p.price * ci.qty;
      qty += ci.qty;
    }
  });
  return { subtotal, qty };
}

function renderCartDrawer() {
  const itemsEl = document.getElementById('cart-drawer-items');
  const deliveryBar = document.getElementById('cart-delivery-bar');
  const { subtotal, qty } = getCartTotals();

  document.getElementById('cart-footer-qty').textContent = qty;
  document.getElementById('cart-footer-total').textContent = formatINR(subtotal);

  if (subtotal >= 499) {
    deliveryBar.textContent = '✓ Your order qualifies for FREE Delivery across India!';
  } else {
    deliveryBar.textContent = `Add ${formatINR(499 - subtotal)} more for FREE Delivery`;
  }

  if (state.cart.length === 0) {
    itemsEl.innerHTML = `
      <div style="text-align:center; padding: 40px 16px;">
        <div style="font-size:3rem;">🛒</div>
        <h3 style="margin:8px 0;">Your ChandanCart Cart is empty</h3>
        <p style="color:var(--text-muted); font-size:0.88rem; margin-bottom:14px;">Explore deals in Rupees (₹) and add items to your cart.</p>
        <button class="btn-amz-primary" id="cart-shop-btn" type="button">Continue Shopping</button>
      </div>
    `;
    document.getElementById('cart-shop-btn').addEventListener('click', () => {
      closeCart();
      navigateTo('categories', { category: 'all' });
    });
    return;
  }

  itemsEl.innerHTML = state.cart
    .map((ci) => {
      const p = getProduct(ci.id);
      if (!p) return '';
      return `
        <div class="cart-item">
          <img src="${p.image}" alt="${p.name}" />
          <div class="cart-item-details">
            <div class="cart-item-title">${p.name}</div>
            <div style="font-weight:700; color:var(--amz-red);">${formatINR(p.price)}</div>
            <div style="font-size:0.76rem; color:var(--amz-green);">In Stock • ${p.delivery}</div>
            <div style="display:flex; align-items:center; justify-content:space-between; margin-top:4px;">
              <div class="qty-controls">
                <button data-cart-dec="${p.id}" type="button">−</button>
                <span>${ci.qty}</span>
                <button data-cart-inc="${p.id}" type="button">+</button>
              </div>
              <button class="link-btn" data-cart-remove="${p.id}" type="button" style="font-size:0.8rem;">Delete</button>
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

function openCart() {
  renderCartDrawer();
  document.getElementById('cart-backdrop').classList.add('open');
  document.getElementById('cart-drawer').classList.add('open');
}

function closeCart() {
  document.getElementById('cart-backdrop').classList.remove('open');
  document.getElementById('cart-drawer').classList.remove('open');
}

function openDrawer() {
  document.getElementById('category-drawer-backdrop').classList.add('open');
  document.getElementById('category-drawer').classList.add('open');
}

function closeDrawer() {
  document.getElementById('category-drawer-backdrop').classList.remove('open');
  document.getElementById('category-drawer').classList.remove('open');
}

// ==================== LOGIN & ACCOUNT ====================
function setupAuthForms() {
  const tabSignIn = document.getElementById('tab-signin');
  const tabRegister = document.getElementById('tab-register');
  const signInForm = document.getElementById('signin-form');
  const registerForm = document.getElementById('register-form');

  tabSignIn.addEventListener('click', () => {
    tabSignIn.classList.add('active');
    tabRegister.classList.remove('active');
    signInForm.classList.remove('hidden');
    registerForm.classList.add('hidden');
  });

  tabRegister.addEventListener('click', () => {
    tabRegister.classList.add('active');
    tabSignIn.classList.remove('active');
    registerForm.classList.remove('hidden');
    signInForm.classList.add('hidden');
  });

  signInForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const identifier = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    const errEl = document.getElementById('signin-error');
    errEl.textContent = '';

    if (!identifier || password.length < 4) {
      errEl.textContent = 'Please enter valid credentials (password min 4 chars).';
      return;
    }

    try {
      const nextState = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password })
      });
      applyBackendState(nextState);
      showToast(`Welcome back, ${state.user.name}!`);
      navigateTo('home');
    } catch (err) {
      errEl.textContent = err.message || 'Sign in failed.';
    }
  });

  registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('reg-name').value.trim();
    const phone = document.getElementById('reg-phone').value.trim();
    const email = document.getElementById('reg-email').value.trim();
    const password = document.getElementById('reg-password').value;
    const errEl = document.getElementById('register-error');
    errEl.textContent = '';

    if (name.length < 2) {
      errEl.textContent = 'Please enter your full name.';
      return;
    }

    try {
      const nextState = await apiRequest('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, phone, email, password })
      });
      applyBackendState(nextState);
      showToast(`Account created! Welcome, ${name}`);
      navigateTo('account');
    } catch (err) {
      errEl.textContent = err.message || 'Account creation failed.';
    }
  });

  document.getElementById('btn-demo-login').addEventListener('click', async () => {
    try {
      const nextState = await apiRequest('/api/auth/demo-login', { method: 'POST' });
      applyBackendState(nextState);
    } catch (err) {
      state.user = {
        name: 'Demo User',
        email: 'demo@example.com',
        phone: '',
        city: 'Demo City',
        pincode: '000000',
        address: 'Demo address'
      };
      saveState();
      updateHeaderUI();
    }
    showToast('Signed in as Demo User');
    navigateTo('home');
  });
}

function renderAccountView() {
  const authActions = document.getElementById('account-auth-actions');
  const content = document.getElementById('account-content');

  if (!state.user) {
    authActions.innerHTML = `<button class="btn-amz-primary" data-view="login" type="button">Sign in / Register</button>`;
    content.innerHTML = `
      <div class="panel-card" style="margin:0 18px; text-align:center; padding:40px 20px;">
        <h2>You are currently browsing as Guest</h2>
        <p style="color:var(--text-muted); margin: 8px 0 18px;">Sign in to manage your delivery addresses, saved wishlist, and view personalized orders.</p>
        <button class="btn-amz-primary" data-view="login" type="button">Go to Login Page</button>
      </div>
    `;
    return;
  }

  authActions.innerHTML = `<button class="btn-amz-outline" id="btn-signout" type="button">Sign Out</button>`;

  const wishProducts = state.wishlist.map(getProduct).filter(Boolean);

  content.innerHTML = `
    <div class="account-grid">
      <div class="panel-card">
        <h2>👤 Profile &amp; Login Security</h2>
        <div class="form-group">
          <label>Full Name</label>
          <input type="text" id="acc-name" value="${state.user.name}" />
        </div>
        <div class="form-group">
          <label>Email Address</label>
          <input type="email" id="acc-email" value="${state.user.email}" />
        </div>
        <div class="form-group">
          <label>Mobile Number (+91)</label>
          <input type="tel" id="acc-phone" value="${state.user.phone || ''}" />
        </div>
        <button class="btn-amz-primary" id="btn-save-profile" type="button">Save Profile</button>
      </div>

      <div class="panel-card">
        <h2>📍 Default Delivery Address</h2>
        <div class="form-group">
          <label>Street / Flat / Area</label>
          <textarea id="acc-address" rows="2">${state.user.address || ''}</textarea>
        </div>
        <div class="form-group">
          <label>City</label>
          <input type="text" id="acc-city" value="${state.user.city || state.city}" />
        </div>
        <div class="form-group">
          <label>PIN Code</label>
          <input type="text" id="acc-pincode" value="${state.user.pincode || state.pincode}" />
        </div>
        <button class="btn-amz-primary" id="btn-save-address" type="button">Update Delivery Address</button>
      </div>

      <div class="panel-card">
        <h2>❤️ Saved Wishlist (${wishProducts.length})</h2>
        ${
          wishProducts.length === 0
            ? '<p style="color:var(--text-muted); font-size:0.9rem;">No saved items yet. Click the heart icon on any product.</p>'
            : wishProducts
                .map(
                  (p) => `
            <div class="quick-buy-item">
              <img src="${p.image}" alt="${p.name}" />
              <div style="flex:1; font-size:0.86rem;">
                <div style="font-weight:600;">${p.name}</div>
                <div style="color:var(--amz-red); font-weight:700;">${formatINR(p.price)}</div>
              </div>
              <button class="btn-amz-primary" data-add-cart="${p.id}" type="button" style="padding:6px 10px; font-size:0.78rem;">Add</button>
            </div>
          `
                )
                .join('')
        }
      </div>
    </div>
  `;

  document.getElementById('btn-signout').addEventListener('click', async () => {
    try {
      const nextState = await apiRequest('/api/auth/logout', { method: 'POST' });
      applyBackendState(nextState);
    } catch (err) {
      state.user = null;
      saveState();
      updateHeaderUI();
      renderAccountView();
    }
    showToast('Signed out successfully');
  });

  document.getElementById('btn-save-profile').addEventListener('click', async () => {
    const name = document.getElementById('acc-name').value.trim() || state.user.name;
    const email = document.getElementById('acc-email').value.trim() || state.user.email;
    const phone = document.getElementById('acc-phone').value.trim() || state.user.phone;
    try {
      const nextState = await apiRequest('/api/account/profile', {
        method: 'PUT',
        body: JSON.stringify({ name, email, phone })
      });
      applyBackendState(nextState);
    } catch (err) {
      state.user.name = name;
      state.user.email = email;
      state.user.phone = phone;
      saveState();
      updateHeaderUI();
    }
    showToast('Profile details saved!');
  });

  document.getElementById('btn-save-address').addEventListener('click', async () => {
    const address = document.getElementById('acc-address').value.trim();
    const city = document.getElementById('acc-city').value.trim() || 'Bengaluru';
    const pincode = document.getElementById('acc-pincode').value.trim() || '560001';
    try {
      const nextState = await apiRequest('/api/account/address', {
        method: 'PUT',
        body: JSON.stringify({ address, city, pincode })
      });
      applyBackendState(nextState);
    } catch (err) {
      state.user.address = address;
      state.user.city = city;
      state.user.pincode = pincode;
      state.city = city;
      state.pincode = pincode;
      saveState();
      updateHeaderUI();
    }
    showToast('Default delivery address updated!');
  });
}

// ==================== BUY DASHBOARD ====================
function renderDashboardView() {
  const totalOrders = state.orders.length;
  const totalSpent = state.orders.reduce((sum, o) => sum + o.total, 0);
  const activeDeliveries = state.orders.filter((o) => o.stage < 4).length;
  const { subtotal: cartSubtotal, qty: cartQty } = getCartTotals();

  document.getElementById('dashboard-kpis').innerHTML = `
    <div class="kpi-card">
      <div class="kpi-label">Total Orders Placed</div>
      <div class="kpi-value">${totalOrders}</div>
      <div class="kpi-sub">All purchases tracked</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Total Spent (INR)</div>
      <div class="kpi-value">${formatINR(totalSpent)}</div>
      <div class="kpi-sub">100% Verified Payments</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Active Deliveries</div>
      <div class="kpi-value">${activeDeliveries}</div>
      <div class="kpi-sub">Fast Prime Dispatch</div>
    </div>
    <div class="kpi-card">
      <div class="kpi-label">Cart Ready to Buy</div>
      <div class="kpi-value">${formatINR(cartSubtotal)}</div>
      <div class="kpi-sub">${cartQty} item(s) waiting</div>
    </div>
  `;

  const filter = document.getElementById('order-filter-select').value;
  const filteredOrders = state.orders.filter((o) => {
    if (filter === 'active') return o.stage < 4;
    if (filter === 'delivered') return o.stage >= 4;
    return true;
  });

  const ordersEl = document.getElementById('dashboard-orders-list');
  if (filteredOrders.length === 0) {
    ordersEl.innerHTML = `<p style="color:var(--text-muted); padding:20px 0;">No orders match this filter.</p>`;
  } else {
    const stages = ['Placed', 'Packed', 'Out for Delivery', 'Delivered'];
    ordersEl.innerHTML = filteredOrders
      .map(
        (order) => `
      <div class="order-card">
        <div class="order-card-head">
          <div><strong>ORDER PLACED:</strong> ${order.date}</div>
          <div><strong>TOTAL:</strong> <span style="color:var(--amz-red); font-weight:700;">${formatINR(order.total)}</span></div>
          <div><strong>PAID VIA:</strong> ${order.paymentMethod}</div>
          <div><strong>ORDER #:</strong> ${order.id}</div>
        </div>
        <div class="order-card-body">
          <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px;">
            <span class="order-status-pill">${order.status}</span>
            <span style="font-size:0.78rem; color:var(--text-muted);">Txn ID: ${order.txnId}</span>
          </div>
          <div class="order-progress">
            ${stages
              .map(
                (label, idx) => `
              <div class="progress-step ${idx + 1 <= order.stage ? 'done' : ''}">
                <div class="progress-bar"></div>
                <span>${label}</span>
              </div>
            `
              )
              .join('')}
          </div>
          ${order.items
            .map(
              (item) => `
            <div class="order-item-row">
              <img src="${item.image}" alt="${item.name}" />
              <div class="order-item-info">
                <div style="font-weight:600;">${item.name}</div>
                <div style="color:var(--text-muted); font-size:0.8rem;">Qty: ${item.qty} • ${formatINR(item.price)}</div>
              </div>
              <button class="btn-amz-buy" data-buy-now="${item.id}" type="button" style="padding:6px 12px; font-size:0.78rem;">Buy Again</button>
            </div>
          `
            )
            .join('')}
        </div>
      </div>
    `
      )
      .join('');
  }

  // Cart Preview inside Buy Dashboard
  const cartPreviewEl = document.getElementById('dashboard-cart-preview');
  if (state.cart.length === 0) {
    cartPreviewEl.innerHTML = `<p style="color:var(--text-muted); font-size:0.88rem;">Your cart is empty. Pick an item below to quick buy.</p>`;
  } else {
    cartPreviewEl.innerHTML =
      state.cart
        .map((ci) => {
          const p = getProduct(ci.id);
          if (!p) return '';
          return `
            <div class="quick-buy-item">
              <img src="${p.image}" alt="${p.name}" />
              <div style="flex:1; font-size:0.84rem;">
                <div style="font-weight:600;">${p.name}</div>
                <div>Qty: ${ci.qty} • <strong>${formatINR(p.price * ci.qty)}</strong></div>
              </div>
            </div>
          `;
        })
        .join('') +
      `<button class="btn-amz-primary full-width" id="dash-open-gateway-inline" style="margin-top:12px;" type="button">
        Pay ${formatINR(cartSubtotal)} • Open Payment Gateway
      </button>`;

    document.getElementById('dash-open-gateway-inline').addEventListener('click', () => openPaymentGatewayFromCart());
  }

  // Quick Buy suggestions
  const quickBuyEl = document.getElementById('dashboard-quick-buy');
  quickBuyEl.innerHTML = PRODUCTS.slice(0, 4)
    .map(
      (p) => `
      <div class="quick-buy-item">
        <img src="${p.image}" alt="${p.name}" />
        <div style="flex:1; font-size:0.82rem;">
          <div style="font-weight:600;">${p.name}</div>
          <div style="color:var(--amz-red); font-weight:700;">${formatINR(p.price)}</div>
        </div>
        <button class="btn-amz-buy" data-buy-now="${p.id}" type="button" style="padding:6px 10px; font-size:0.76rem;">Buy</button>
      </div>
    `
    )
    .join('');
}

// ==================== PRODUCT QUICK VIEW MODAL ====================
function openProductModal(productId) {
  const p = getProduct(productId);
  if (!p) return;
  const off = calcDiscount(p.price, p.mrp);
  const body = document.getElementById('product-modal-body');

  body.innerHTML = `
    <div class="product-modal-grid">
      <img src="${p.image}" alt="${p.name}" />
      <div>
        <span class="order-status-pill" style="margin-bottom:8px;">${p.badge || 'In Stock'}</span>
        <h2 style="font-size:1.25rem; margin-bottom:6px;">${p.name}</h2>
        <div class="product-rating" style="margin-bottom:10px;">
          <span class="stars">${'★'.repeat(Math.floor(p.rating))}</span>
          <span>${p.rating} out of 5</span>
          <span class="reviews-count">${p.reviews.toLocaleString('en-IN')} ratings</span>
        </div>
        <div class="price-block" style="margin-bottom:10px;">
          <span class="price-rupee" style="font-size:1.65rem;">${formatINR(p.price)}</span>
          <span class="price-mrp">M.R.P.: ${formatINR(p.mrp)}</span>
          <span class="price-off">${off}% off</span>
        </div>
        <p style="font-size:0.9rem; color:var(--text-muted); margin-bottom:14px;">${p.description}</p>
        <div style="font-size:0.84rem; color:var(--amz-green); font-weight:600; margin-bottom:16px;">
          ✓ ${p.delivery} • Inclusive of all taxes (INR ₹)
        </div>
        <div style="display:flex; gap:10px; flex-wrap:wrap;">
          <button class="btn-amz-primary" id="modal-add-btn" type="button" style="flex:1;">Add to Cart</button>
          <button class="btn-amz-buy" id="modal-buy-btn" type="button" style="flex:1;">Buy Now (Open Gateway)</button>
        </div>
      </div>
    </div>
  `;

  document.getElementById('modal-add-btn').addEventListener('click', () => {
    addToCart(p.id, 1);
    closeProductModal();
  });

  document.getElementById('modal-buy-btn').addEventListener('click', () => {
    closeProductModal();
    openPaymentGatewayForProduct(p.id);
  });

  document.getElementById('product-modal-backdrop').classList.add('open');
}

function closeProductModal() {
  document.getElementById('product-modal-backdrop').classList.remove('open');
}

// ==================== FINAL PAYMENT GATEWAY ====================
function openPaymentGatewayFromCart() {
  if (state.cart.length === 0) {
    showToast('Your cart is empty! Add a product first.');
    return;
  }
  checkoutContext = {
    items: state.cart.map((c) => ({ ...c })),
    fromCart: true,
    paymentMethod: 'UPI',
    upiApp: 'Google Pay',
    promoCode: '',
    discountAmount: 0
  };
  closeCart();
  renderPaymentGateway();
  document.getElementById('payment-modal-backdrop').classList.add('open');
}

function openPaymentGatewayForProduct(productId) {
  checkoutContext = {
    items: [{ id: productId, qty: 1 }],
    fromCart: false,
    paymentMethod: 'UPI',
    upiApp: 'Google Pay',
    promoCode: '',
    discountAmount: 0
  };
  renderPaymentGateway();
  document.getElementById('payment-modal-backdrop').classList.add('open');
}

function closePaymentGateway() {
  document.getElementById('payment-modal-backdrop').classList.remove('open');
}

function renderPaymentGateway() {
  const { subtotal, qty } = getCartTotals(checkoutContext.items);
  const deliveryFee = subtotal >= 499 ? 0 : 40;
  const finalTotal = Math.max(0, subtotal + deliveryFee - checkoutContext.discountAmount);
  const userAddress = state.user
    ? `${state.user.name}, ${state.user.address}, ${state.user.city} - ${state.user.pincode}`
    : `Guest Shopper, MG Road, ${state.city} - ${state.pincode}`;

  const body = document.getElementById('payment-modal-body');

  body.innerHTML = `
    <div class="gateway-header">
      <div>
        <h2 style="font-size:1.25rem;">🔒 ChandanPay Final Payment Gateway</h2>
        <div style="font-size:0.82rem; color:var(--text-muted);">256-bit Encrypted Checkout • Currency: Indian Rupees (₹)</div>
      </div>
      <span class="gateway-badge">RBI Compliant • Safe Pay</span>
    </div>

    <div class="gateway-grid">
      <!-- Left: Payment Methods -->
      <div>
        <div style="background:#f8fafc; padding:10px 12px; border-radius:8px; border:1px solid #e2e8f0; margin-bottom:12px; font-size:0.84rem;">
          <strong>Delivering to:</strong> ${userAddress}
          ${!state.user ? `<button class="link-btn" id="gw-login-btn" type="button" style="margin-left:8px; font-size:0.8rem;">Sign in</button>` : ''}
        </div>

        <h3 style="font-size:0.98rem; margin-bottom:8px;">Select Payment Method</h3>
        <div class="payment-methods">
          <label class="pay-method-option ${checkoutContext.paymentMethod === 'upi' ? 'selected' : ''}">
            <input type="radio" name="payMethod" value="upi" ${checkoutContext.paymentMethod === 'upi' ? 'checked' : ''} />
            <span><strong>UPI</strong> (Google Pay, PhonePe, Paytm, BHIM)</span>
          </label>
          <label class="pay-method-option ${checkoutContext.paymentMethod === 'card' ? 'selected' : ''}">
            <input type="radio" name="payMethod" value="card" ${checkoutContext.paymentMethod === 'card' ? 'checked' : ''} />
            <span><strong>Credit / Debit Card</strong> (Visa, Mastercard, RuPay)</span>
          </label>
          <label class="pay-method-option ${checkoutContext.paymentMethod === 'netbanking' ? 'selected' : ''}">
            <input type="radio" name="payMethod" value="netbanking" ${checkoutContext.paymentMethod === 'netbanking' ? 'checked' : ''} />
            <span><strong>Net Banking</strong> (SBI, HDFC, ICICI, Axis)</span>
          </label>
          <label class="pay-method-option ${checkoutContext.paymentMethod === 'cod' ? 'selected' : ''}">
            <input type="radio" name="payMethod" value="cod" ${checkoutContext.paymentMethod === 'cod' ? 'checked' : ''} />
            <span><strong>Cash on Delivery (COD)</strong> / Pay on Delivery</span>
          </label>
        </div>

        <div class="pay-method-panel" id="pay-method-details">
          ${renderPaymentMethodFields()}
        </div>

        <div class="form-error" id="gateway-error"></div>

        <button class="btn-amz-primary full-width" id="btn-pay-now" type="button" style="font-size:1rem; padding:12px;">
          ${checkoutContext.paymentMethod === 'cod' ? `Place COD Order (${formatINR(finalTotal)})` : `Pay ${formatINR(finalTotal)} Securely Now`}
        </button>
      </div>

      <!-- Right: Order Summary -->
      <div class="summary-box">
        <h3 style="font-size:1rem; margin-bottom:10px;">Order Summary (${qty} item${qty > 1 ? 's' : ''})</h3>
        <div style="max-height:150px; overflow-y:auto; margin-bottom:10px;">
          ${checkoutContext.items
            .map((ci) => {
              const p = getProduct(ci.id);
              return `
                <div style="display:flex; justify-content:space-between; font-size:0.82rem; margin-bottom:6px; gap:8px;">
                  <span>${p.name.slice(0, 34)}... × ${ci.qty}</span>
                  <strong>${formatINR(p.price * ci.qty)}</strong>
                </div>
              `;
            })
            .join('')}
        </div>

        <div class="promo-row">
          <input type="text" id="promo-input" placeholder="Promo code (try SAVE10)" value="${checkoutContext.promoCode}" />
          <button class="btn-amz-outline" id="btn-apply-promo" type="button">Apply</button>
        </div>

        <div class="summary-row">
          <span>Items Subtotal:</span>
          <span>${formatINR(subtotal)}</span>
        </div>
        <div class="summary-row">
          <span>Delivery Charges:</span>
          <span>${deliveryFee === 0 ? '<span style="color:var(--amz-green); font-weight:700;">FREE</span>' : formatINR(deliveryFee)}</span>
        </div>
        ${
          checkoutContext.discountAmount > 0
            ? `<div class="summary-row" style="color:var(--amz-green); font-weight:700;">
                <span>Promo Discount (${checkoutContext.promoCode}):</span>
                <span>−${formatINR(checkoutContext.discountAmount)}</span>
              </div>`
            : ''
        }
        <div class="summary-row summary-total">
          <span>Order Total:</span>
          <span>${formatINR(finalTotal)}</span>
        </div>
        <div style="font-size:0.75rem; color:var(--text-muted); margin-top:8px;">
          Tip: Use code <strong>SAVE10</strong> for 10% instant discount.
        </div>
      </div>
    </div>
  `;

  // Bind events inside payment gateway
  const gwLogin = document.getElementById('gw-login-btn');
  if (gwLogin) {
    gwLogin.addEventListener('click', () => {
      closePaymentGateway();
      navigateTo('login');
    });
  }

  document.querySelectorAll('input[name="payMethod"]').forEach((radio) => {
    radio.addEventListener('change', (e) => {
      checkoutContext.paymentMethod = e.target.value;
      renderPaymentGateway();
    });
  });

  document.querySelectorAll('.upi-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      checkoutContext.upiApp = chip.dataset.upi;
      renderPaymentGateway();
    });
  });

  document.getElementById('btn-apply-promo').addEventListener('click', () => {
    const code = document.getElementById('promo-input').value.trim().toUpperCase();
    if (code === 'SAVE10') {
      checkoutContext.promoCode = 'SAVE10';
      checkoutContext.discountAmount = Math.round(subtotal * 0.1);
      showToast(`SAVE10 applied! You saved ${formatINR(checkoutContext.discountAmount)}`);
    } else if (code === 'WELCOME200') {
      checkoutContext.promoCode = 'WELCOME200';
      checkoutContext.discountAmount = Math.min(200, subtotal);
      showToast(`WELCOME200 applied! You saved ${formatINR(checkoutContext.discountAmount)}`);
    } else {
      checkoutContext.promoCode = '';
      checkoutContext.discountAmount = 0;
      showToast('Invalid promo code. Try SAVE10 or WELCOME200.');
    }
    renderPaymentGateway();
  });

  document.getElementById('btn-pay-now').addEventListener('click', () => {
    handleFinalPayment(finalTotal, userAddress);
  });
}

function renderPaymentMethodFields() {
  if (checkoutContext.paymentMethod === 'upi') {
    const apps = ['Google Pay', 'PhonePe', 'Paytm', 'BHIM UPI'];
    return `
      <div style="font-size:0.84rem; font-weight:700;">Choose UPI App:</div>
      <div class="upi-apps">
        ${apps
          .map(
            (app) => `
          <button type="button" class="upi-chip ${checkoutContext.upiApp === app ? 'active' : ''}" data-upi="${app}">${app}</button>
        `
          )
          .join('')}
      </div>
      <div class="form-group" style="margin-bottom:8px;">
        <label for="upi-id-input">Enter UPI ID (Optional if scanning QR)</label>
        <input type="text" id="upi-id-input" placeholder="yourname@okaxis" value="chandan@okicici" />
      </div>
      <div class="qr-box">
        <div style="font-size:2rem;">📲</div>
        <div><strong>Instant UPI QR Ready</strong><br/>Scan or click Pay Now to approve in ${checkoutContext.upiApp}</div>
      </div>
    `;
  }

  if (checkoutContext.paymentMethod === 'card') {
    return `
      <div class="form-group">
        <label for="card-num">Card Number</label>
        <input type="text" id="card-num" maxlength="19" placeholder="4532 8910 2234 5678" value="4532 8910 2234 5678" />
      </div>
      <div style="display:grid; grid-template-columns:1fr 1fr; gap:10px;">
        <div class="form-group">
          <label for="card-exp">Expiry (MM/YY)</label>
          <input type="text" id="card-exp" maxlength="5" placeholder="08/29" value="08/29" />
        </div>
        <div class="form-group">
          <label for="card-cvv">CVV</label>
          <input type="password" id="card-cvv" maxlength="4" placeholder="123" value="456" />
        </div>
      </div>
    `;
  }

  if (checkoutContext.paymentMethod === 'netbanking') {
    return `
      <div class="form-group" style="margin-bottom:0;">
        <label for="nb-bank">Select Your Bank</label>
        <select id="nb-bank">
          <option value="State Bank of India">State Bank of India (SBI)</option>
          <option value="HDFC Bank">HDFC Bank</option>
          <option value="ICICI Bank">ICICI Bank</option>
          <option value="Axis Bank">Axis Bank</option>
          <option value="Kotak Mahindra Bank">Kotak Mahindra Bank</option>
        </select>
      </div>
    `;
  }

  return `
    <div style="font-size:0.86rem;">
      <strong>Cash / UPI on Delivery</strong><br/>
      Pay securely via cash or UPI QR when your package arrives at your doorstep.
    </div>
  `;
}

function handleFinalPayment(finalTotal, userAddress) {
  const errEl = document.getElementById('gateway-error');
  errEl.textContent = '';

  let methodLabel = 'Cash on Delivery';
  if (checkoutContext.paymentMethod === 'upi') {
    const upiId = document.getElementById('upi-id-input').value.trim();
    if (upiId && !upiId.includes('@')) {
      errEl.textContent = 'Please enter a valid UPI ID containing "@".';
      return;
    }
    methodLabel = `UPI (${checkoutContext.upiApp})`;
  } else if (checkoutContext.paymentMethod === 'card') {
    const num = document.getElementById('card-num').value.replace(/\s+/g, '');
    const cvv = document.getElementById('card-cvv').value.trim();
    if (num.length < 12 || cvv.length < 3) {
      errEl.textContent = 'Please enter a valid card number and CVV.';
      return;
    }
    methodLabel = `Card ending ${num.slice(-4)}`;
  } else if (checkoutContext.paymentMethod === 'netbanking') {
    const bank = document.getElementById('nb-bank').value;
    methodLabel = `Net Banking (${bank})`;
  }

  const body = document.getElementById('payment-modal-body');
  body.innerHTML = `
    <div class="gateway-processing">
      <div class="spinner"></div>
      <h2>Processing Payment of ${formatINR(finalTotal)}...</h2>
      <p style="color:var(--text-muted); margin-top:6px;">Connecting securely via ${methodLabel}. Do not close this window.</p>
    </div>
  `;

  setTimeout(async () => {
    let savedOrder = null;
    try {
      savedOrder = await apiRequest('/api/orders', {
        method: 'POST',
        body: JSON.stringify({
          items: checkoutContext.items.map((ci) => ({ id: ci.id, qty: ci.qty })),
          paymentMethod: methodLabel,
          promoCode: checkoutContext.promoCode || '',
          discountAmount: checkoutContext.discountAmount || 0,
          total: finalTotal,
          address: userAddress,
          fromCart: Boolean(checkoutContext.fromCart),
          isCod: checkoutContext.paymentMethod === 'cod'
        })
      });
      const freshState = await apiRequest('/api/state');
      applyBackendState(freshState);
    } catch (err) {
      const orderIdFallback = 'OD-408-' + Math.floor(1000000 + Math.random() * 8999999);
      const txnIdFallback = 'TXN' + Math.floor(100000000 + Math.random() * 899999999);
      const todayStr = new Date().toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric'
      });

      savedOrder = {
        id: orderIdFallback,
        date: todayStr,
        status: checkoutContext.paymentMethod === 'cod' ? 'Order Confirmed (COD)' : 'Paid & Placed',
        stage: 1,
        paymentMethod: methodLabel,
        txnId: txnIdFallback,
        total: finalTotal,
        address: userAddress,
        items: checkoutContext.items.map((ci) => {
          const p = getProduct(ci.id);
          return { id: p.id, name: p.name, price: p.price, qty: ci.qty, image: p.image };
        })
      };

      state.orders.unshift(savedOrder);
      if (checkoutContext.fromCart) {
        state.cart = [];
      }
      saveState();
      updateHeaderUI();
    }

    const orderId = savedOrder.id;
    const txnId = savedOrder.txnId;

    body.innerHTML = `
      <div class="gateway-success">
        <div class="success-check">✓</div>
        <h2>Payment Successful! Order Confirmed</h2>
        <p style="color:var(--text-muted); margin: 8px 0 16px;">
          Thank you for shopping on AmazeKart.in. Your order has been added to your Buy Dashboard.
        </p>
        <div class="summary-box" style="max-width:440px; margin: 0 auto 18px; text-align:left;">
          <div class="summary-row"><span>Order ID:</span><strong>${orderId}</strong></div>
          <div class="summary-row"><span>Transaction ID:</span><strong>${txnId}</strong></div>
          <div class="summary-row"><span>Payment Method:</span><strong>${methodLabel}</strong></div>
          <div class="summary-row summary-total"><span>Amount Paid:</span><span>${formatINR(finalTotal)}</span></div>
        </div>
        <div style="display:flex; gap:10px; justify-content:center; flex-wrap:wrap;">
          <button class="btn-amz-primary" id="gw-go-dashboard" type="button">View in Buy Dashboard</button>
          <button class="btn-amz-outline" id="gw-continue-shop" type="button">Continue Shopping</button>
        </div>
      </div>
    `;

    document.getElementById('gw-go-dashboard').addEventListener('click', () => {
      closePaymentGateway();
      navigateTo('dashboard');
    });

    document.getElementById('gw-continue-shop').addEventListener('click', () => {
      closePaymentGateway();
      navigateTo('home');
    });
  }, 1300);
}

// ==================== GLOBAL EVENT BINDINGS ====================
function initApp() {
  // Populate drawer categories
  document.getElementById('drawer-category-list').innerHTML = CATEGORIES.map(
    (cat) => `
      <button class="drawer-link" data-view="categories" data-category="${cat.id}" type="button">
        ${cat.icon} ${cat.name}
      </button>
    `
  ).join('');

  // Delegated click handler for dynamic product cards & navigation links
  document.addEventListener('click', (e) => {
    const viewBtn = e.target.closest('[data-view]');
    if (viewBtn) {
      e.preventDefault();
      navigateTo(viewBtn.dataset.view, {
        category: viewBtn.dataset.category !== undefined ? viewBtn.dataset.category : activeCategory
      });
      return;
    }

    const addCartBtn = e.target.closest('[data-add-cart]');
    if (addCartBtn) {
      addToCart(addCartBtn.dataset.addCart, 1);
      return;
    }

    const buyNowBtn = e.target.closest('[data-buy-now]');
    if (buyNowBtn) {
      openPaymentGatewayForProduct(buyNowBtn.dataset.buyNow);
      return;
    }

    const inspectBtn = e.target.closest('[data-inspect]');
    if (inspectBtn) {
      openProductModal(inspectBtn.dataset.inspect);
      return;
    }

    const wishBtn = e.target.closest('[data-wish]');
    if (wishBtn) {
      const id = wishBtn.dataset.wish;
      const wasInWish = state.wishlist.includes(id);
      apiRequest('/api/wishlist/toggle', {
        method: 'POST',
        body: JSON.stringify({ product_id: id })
      })
        .then((nextState) => {
          applyBackendState(nextState);
          showToast(wasInWish ? 'Removed from Wishlist' : 'Saved to your Wishlist ❤️');
        })
        .catch(() => {
          if (wasInWish) {
            state.wishlist = state.wishlist.filter((w) => w !== id);
            showToast('Removed from Wishlist');
          } else {
            state.wishlist.push(id);
            showToast('Saved to your Wishlist ❤️');
          }
          saveState();
          if (currentView === 'home') renderHomeView();
          if (currentView === 'categories') renderCategoriesView();
        });
      return;
    }

    const homePill = e.target.closest('[data-home-pill]');
    if (homePill) {
      homeQuickFilter = homePill.dataset.homePill;
      renderHomeView();
      return;
    }

    const catTab = e.target.closest('[data-cat-tab]');
    if (catTab) {
      activeCategory = catTab.dataset.catTab;
      renderCategoriesView();
      return;
    }

    const cartInc = e.target.closest('[data-cart-inc]');
    if (cartInc) updateCartQty(cartInc.dataset.cartInc, 1);

    const cartDec = e.target.closest('[data-cart-dec]');
    if (cartDec) updateCartQty(cartDec.dataset.cartDec, -1);

    const cartRem = e.target.closest('[data-cart-remove]');
    if (cartRem) removeFromCart(cartRem.dataset.cartRem || cartRem.dataset.cartRemove);
  });

  // Top Header Navigation
  document.getElementById('nav-account-btn').addEventListener('click', () => {
    navigateTo(state.user ? 'account' : 'login');
  });

  document.getElementById('nav-cart-btn').addEventListener('click', openCart);
  document.getElementById('btn-close-cart').addEventListener('click', closeCart);
  document.getElementById('cart-backdrop').addEventListener('click', closeCart);
  document.getElementById('drawer-cart-link').addEventListener('click', () => {
    closeDrawer();
    openCart();
  });

  document.getElementById('btn-open-drawer').addEventListener('click', openDrawer);
  document.getElementById('btn-close-drawer').addEventListener('click', closeDrawer);
  document.getElementById('category-drawer-backdrop').addEventListener('click', closeDrawer);

  document.getElementById('btn-proceed-to-buy').addEventListener('click', openPaymentGatewayFromCart);
  document.getElementById('dash-checkout-cart-btn').addEventListener('click', openPaymentGatewayFromCart);
  document.getElementById('btn-view-buy-dashboard').addEventListener('click', () => {
    closeCart();
    navigateTo('dashboard');
  });

  document.getElementById('btn-close-product-modal').addEventListener('click', closeProductModal);
  document.getElementById('product-modal-backdrop').addEventListener('click', (e) => {
    if (e.target.id === 'product-modal-backdrop') closeProductModal();
  });

  document.getElementById('btn-close-payment-modal').addEventListener('click', closePaymentGateway);

  // Search form
  document.getElementById('search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    searchQuery = document.getElementById('search-input').value;
    const cat = document.getElementById('search-category-select').value;
    navigateTo('categories', { category: cat });
  });

  // Category Price & Sort controls
  const priceRange = document.getElementById('price-filter-range');
  priceRange.addEventListener('input', (e) => {
    maxPriceFilter = Number(e.target.value);
    document.getElementById('price-filter-label').textContent = formatINR(maxPriceFilter);
    renderCategoriesView();
  });

  document.getElementById('sort-select').addEventListener('change', (e) => {
    sortMode = e.target.value;
    renderCategoriesView();
  });

  document.getElementById('order-filter-select').addEventListener('change', renderDashboardView);

  // Location quick change
  document.getElementById('btn-change-location').addEventListener('click', async () => {
    const newPin = prompt('Enter your 6-digit Indian PIN code:', state.user?.pincode || state.pincode);
    if (newPin && /^\d{6}$/.test(newPin.trim())) {
      const cleanPin = newPin.trim();
      try {
        const nextState = await apiRequest('/api/location', {
          method: 'PATCH',
          body: JSON.stringify({ pincode: cleanPin })
        });
        applyBackendState(nextState);
      } catch (err) {
        state.pincode = cleanPin;
        if (state.user) state.user.pincode = cleanPin;
        saveState();
        updateHeaderUI();
      }
      showToast(`Delivery PIN updated to ${cleanPin}`);
    } else if (newPin !== null) {
      showToast('Please enter a valid 6-digit PIN code');
    }
  });

  // Hero slider
  const slides = document.querySelectorAll('.hero-slide');
  const setSlide = (idx) => {
    heroIndex = (idx + slides.length) % slides.length;
    slides.forEach((s, i) => s.classList.toggle('active', i === heroIndex));
  };
  document.getElementById('hero-prev').addEventListener('click', () => setSlide(heroIndex - 1));
  document.getElementById('hero-next').addEventListener('click', () => setSlide(heroIndex + 1));
  setInterval(() => setSlide(heroIndex + 1), 6500);

  document.getElementById('btn-back-to-top').addEventListener('click', () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });

  setupAuthForms();
  updateHeaderUI();
  renderHomeView();
  syncFromBackend();
}

document.addEventListener('DOMContentLoaded', initApp);
