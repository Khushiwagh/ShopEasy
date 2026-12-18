// ShopEasy - Single file full-stack e-commerce demo
// Setup in terminal:
// npm init -y
// npm install express better-sqlite3 bcryptjs express-session
// node server.js
// Open http://localhost:3000
// Admin: admin@shopeasy.local / Admin@123
// Change SESSION_SECRET and admin credentials before any public deployment.

const express = require("express");
const session = require("express-session");
const bcrypt = require("bcryptjs");
const Database = require("better-sqlite3");
const path = require("path");

const app = express(), db = new Database(path.join(__dirname, "shopeasy.db"));
const PORT = process.env.PORT || 3000;
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'customer');
CREATE TABLE IF NOT EXISTS products(id INTEGER PRIMARY KEY, name TEXT NOT NULL, description TEXT DEFAULT '', category TEXT NOT NULL, price REAL NOT NULL, image TEXT DEFAULT '', stock INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS orders(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, customer_name TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL, total REAL NOT NULL, status TEXT NOT NULL DEFAULT 'Placed', created_at TEXT DEFAULT CURRENT_TIMESTAMP, FOREIGN KEY(user_id) REFERENCES users(id));
CREATE TABLE IF NOT EXISTS order_items(id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL, product_id INTEGER, product_name TEXT NOT NULL, price REAL NOT NULL, quantity INTEGER NOT NULL, FOREIGN KEY(order_id) REFERENCES orders(id) ON DELETE CASCADE, FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE SET NULL);
`);
const seed = [
 ["Classic Sneakers","Comfortable everyday sneakers","Fashion",1499,"https://images.unsplash.com/photo-1542291026-7eec264c27ff?w=700",20],
 ["Wireless Headphones","Clear sound for everyday listening","Electronics",2299,"https://images.unsplash.com/photo-1505740420928-5e560c06d30e?w=700",12],
 ["Minimal Wrist Watch","A timeless everyday watch","Accessories",1899,"https://images.unsplash.com/photo-1523275335684-37898b6baf30?w=700",10],
 ["Travel Backpack","Spacious bag for work and travel","Accessories",1299,"https://images.unsplash.com/photo-1553062407-98eeb64c6a62?w=700",15],
 ["Smartphone","A modern phone for everyday use","Electronics",15999,"https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?w=700",8],
 ["Sunglasses","Classic style for sunny days","Fashion",899,"https://images.unsplash.com/photo-1511499767150-a48a237f0083?w=700",20],
 ["Coffee Mug","Ceramic mug for your daily coffee","Home",399,"https://images.unsplash.com/photo-1511920170033-f8396924c348?w=700",25],
 ["Desk Lamp","Warm light for your workspace","Home",999,"https://images.unsplash.com/photo-1507473885765-e6ed057f782c?w=700",9]
];
if (!db.prepare("SELECT COUNT(*) n FROM products").get().n) {
 const ins=db.prepare("INSERT INTO products(name,description,category,price,image,stock) VALUES(?,?,?,?,?,?)");
 db.transaction(rows=>rows.forEach(x=>ins.run(...x)))(seed);
}
const adminEmail=process.env.ADMIN_EMAIL||"admin@shopeasy.local";
if(!db.prepare("SELECT id FROM users WHERE email=?").get(adminEmail))
 db.prepare("INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,'admin')")
 .run("ShopEasy Admin",adminEmail,bcrypt.hashSync(process.env.ADMIN_PASSWORD||"Admin@123",12));

app.use(express.json({limit:"100kb"}));
app.use(session({secret:process.env.SESSION_SECRET||"change-this-secret-before-deployment",resave:false,saveUninitialized:false,cookie:{httpOnly:true,sameSite:"lax",maxAge:8*60*60*1000}}));
const auth=(q,s,n)=>q.session.user?n():s.status(401).json({error:"Please login first."});
const isAdmin=(q,s,n)=>q.session.user?.role==="admin"?n():s.status(403).json({error:"Admin access required."});
const safe=u=>({id:u.id,name:u.name,email:u.email,role:u.role});

app.get("/api/me",(q,s)=>s.json({user:q.session.user||null}));
app.post("/api/register",(q,s)=>{
 const {name,email,password}=q.body||{};
 if(!name||!email||!password||String(password).length<8)return s.status(400).json({error:"Enter name, email and password (minimum 8 characters)."});
 try{const r=db.prepare("INSERT INTO users(name,email,password_hash) VALUES(?,?,?)").run(String(name).trim(),String(email).trim().toLowerCase(),bcrypt.hashSync(String(password),12));q.session.user=safe(db.prepare("SELECT * FROM users WHERE id=?").get(r.lastInsertRowid));s.status(201).json({user:q.session.user});}
 catch(e){s.status(409).json({error:"Email is already registered."});}
});
app.post("/api/login",(q,s)=>{
 const u=db.prepare("SELECT * FROM users WHERE email=?").get(String(q.body.email||"").trim().toLowerCase());
 if(!u||!bcrypt.compareSync(String(q.body.password||""),u.password_hash))return s.status(401).json({error:"Incorrect email or password."});
 q.session.user=safe(u);s.json({user:q.session.user});
});
app.post("/api/logout",(q,s)=>q.session.destroy(()=>s.json({ok:true})));
app.get("/api/products",(q,s)=>{
 let sql="SELECT * FROM products WHERE 1=1",p=[];
 if(q.query.q){sql+=" AND (name LIKE ? OR description LIKE ?)";p.push("%"+q.query.q+"%","%"+q.query.q+"%");}
 if(q.query.category&&q.query.category!=="All"){sql+=" AND category=?";p.push(q.query.category);}
 sql+=q.query.sort==="low"?" ORDER BY price ASC":q.query.sort==="high"?" ORDER BY price DESC":" ORDER BY id DESC";
 s.json(db.prepare(sql).all(...p));
});
app.post("/api/orders",auth,(q,s)=>{
 const {customerName,phone,address,items}=q.body||{};
 if(!customerName||!phone||!address||!Array.isArray(items)||!items.length)return s.status(400).json({error:"Complete delivery details and cart."});
 try{
  const order=db.transaction(()=>{
   let total=0,lines=[];
   for(const it of items){const id=Number(it.productId),qty=Number(it.quantity);if(!Number.isInteger(id)||!Number.isInteger(qty)||qty<1||qty>20)throw Error("Invalid cart item.");const p=db.prepare("SELECT * FROM products WHERE id=?").get(id);if(!p||p.stock<qty)throw Error("Insufficient stock for "+(p?.name||"product"));total+=p.price*qty;lines.push({p,qty});}
   const r=db.prepare("INSERT INTO orders(user_id,customer_name,phone,address,total) VALUES(?,?,?,?,?)").run(q.session.user.id,String(customerName),String(phone),String(address),total);
   for(const x of lines){db.prepare("INSERT INTO order_items(order_id,product_id,product_name,price,quantity) VALUES(?,?,?,?,?)").run(r.lastInsertRowid,x.p.id,x.p.name,x.p.price,x.qty);db.prepare("UPDATE products SET stock=stock-? WHERE id=?").run(x.qty,x.p.id);}
   return {id:r.lastInsertRowid,total};
  });s.status(201).json({order});
 }catch(e){s.status(400).json({error:e.message});}
});
app.get("/api/orders",auth,(q,s)=>{const a=db.prepare("SELECT * FROM orders WHERE user_id=? ORDER BY id DESC").all(q.session.user.id);s.json(a.map(o=>({...o,items:db.prepare("SELECT product_name,price,quantity FROM order_items WHERE order_id=?").all(o.id)})));});
app.get("/api/admin/summary",auth,isAdmin,(q,s)=>s.json({products:db.prepare("SELECT COUNT(*) n FROM products").get().n,orders:db.prepare("SELECT COUNT(*) n FROM orders").get().n,customers:db.prepare("SELECT COUNT(*) n FROM users WHERE role='customer'").get().n,revenue:db.prepare("SELECT COALESCE(SUM(total),0) n FROM orders").get().n}));
app.get("/api/admin/orders",auth,isAdmin,(q,s)=>s.json(db.prepare("SELECT orders.*,users.email FROM orders JOIN users ON users.id=orders.user_id ORDER BY orders.id DESC").all()));
app.patch("/api/admin/orders/:id",auth,isAdmin,(q,s)=>{if(!["Placed","Processing","Shipped","Delivered","Cancelled"].includes(q.body.status))return s.status(400).json({error:"Invalid status"});const r=db.prepare("UPDATE orders SET status=? WHERE id=?").run(q.body.status,q.params.id);s.json({updated:!!r.changes});});
app.post("/api/admin/products",auth,isAdmin,(q,s)=>{const {name,description="",category,price,image="",stock}=q.body||{};if(!name||!category||!Number.isFinite(+price)||+price<0||!Number.isInteger(+stock)||+stock<0)return s.status(400).json({error:"Invalid product details"});const r=db.prepare("INSERT INTO products(name,description,category,price,image,stock) VALUES(?,?,?,?,?,?)").run(name,description,category,+price,image,+stock);s.status(201).json({id:r.lastInsertRowid});});
app.delete("/api/admin/products/:id",auth,isAdmin,(q,s)=>{const r=db.prepare("DELETE FROM products WHERE id=?").run(q.params.id);s.json({deleted:!!r.changes});});

/* Frontend (HTML + CSS + browser JavaScript) is embedded below in this same server.js file. */
const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>ShopEasy</title>
<style>
*{box-sizing:border-box}body{margin:0;font:15px Arial,sans-serif;color:#23342c}header{position:sticky;top:0;background:white;border-bottom:1px solid #ddd;padding:17px 5%;display:flex;justify-content:space-between;align-items:center;z-index:4}.logo{font-size:25px;font-weight:bold;color:#315f49;text-decoration:none}nav{display:flex;gap:20px}a{color:#52645b;text-decoration:none}button{padding:10px 14px;border:0;border-radius:4px;cursor:pointer;font:inherit}.green{background:#315f49;color:white}.soft{background:#edf3ee;color:#315f49}.hide{display:none!important}.hero{margin:25px 5%;padding:45px 7%;background:#f1f3eb;display:flex;align-items:center;justify-content:space-between;gap:25px}.hero h1{font: bold clamp(38px,5vw,60px) Georgia;margin:12px 0}.hero h1 span{color:#315f49}.hero img{width:45%;height:260px;object-fit:cover}.section{padding:45px 6%}.head{display:flex;justify-content:space-between;align-items:end;gap:15px}.head h2{font: bold 34px Georgia}.filters{display:flex;gap:8px}input,select,textarea{padding:11px;border:1px solid #d8e0d9;border-radius:4px;font:inherit;max-width:100%}.chips{display:flex;gap:8px;flex-wrap:wrap;margin:15px 0}.chip{border:1px solid #d8e0d9;background:white;border-radius:25px}.chip.active{background:#315f49;color:white}.grid{display:grid;grid-template-columns:repeat(4,1fr);gap:17px}.card{border:1px solid #e1e7e1;border-radius:5px;overflow:hidden}.card img{width:100%;height:185px;object-fit:cover}.body{padding:13px}.muted{color:#78857d}.row{display:flex;justify-content:space-between;align-items:center;gap:8px}.cart{position:fixed;right:-410px;top:0;width:min(390px,100%);height:100vh;background:white;z-index:8;padding:22px;overflow:auto;transition:.2s}.cart.open{right:0;box-shadow:0 0 0 100vmax #0007}.line{display:flex;gap:10px;padding:12px 0;border-bottom:1px solid #eee}.line img{width:58px;height:58px;object-fit:cover}.line div{flex:1}.modal{display:none;position:fixed;z-index:10;top:50%;left:50%;transform:translate(-50%,-50%);width:min(400px,92vw);padding:25px;background:white;box-shadow:0 0 0 100vmax #0007;border-radius:6px}.modal.open{display:block}.modal form{display:grid;gap:10px}.modal textarea{min-height:80px}.close{float:right;background:none;font-size:24px;padding:0}.box,.stat{border:1px solid #e1e7e1;padding:14px;margin:10px 0;border-radius:5px}.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:10px}.stat b{display:block;font-size:24px;margin-top:7px}.error{color:#b42318}footer{text-align:center;padding:30px;background:#f1f3eb;color:#78857d}@media(max-width:850px){.grid{grid-template-columns:repeat(2,1fr)}.stats{grid-template-columns:repeat(2,1fr)}}@media(max-width:560px){nav{display:none}.hero{display:block}.hero img{width:100%;margin-top:20px}.head{display:block}.grid{gap:10px}.card img{height:135px}.section{padding:35px 4%}}
</style></head><body>
<header><a class="logo" href="/">ShopEasy</a><nav><a href="#shop">Shop</a><a href="#orders" id="ordersLink" class="hide">My Orders</a><a href="#admin" id="adminLink" class="hide">Admin</a></nav><div><span id="welcome"></span> <button id="loginBtn" class="soft">Login</button><button id="logoutBtn" class="soft hide">Logout</button> <button id="cartBtn" class="green">Cart <b id="count">0</b></button></div></header>
<section class="hero"><div><p class="muted">THE EVERYDAY STORE</p><h1>Find your next<br><span>favorite thing.</span></h1><p class="muted">Shop fashion, technology and everyday essentials.</p><a href="#shop"><button class="green">Explore products</button></a></div><img src="https://images.unsplash.com/photo-1441986300917-64674bd600d8?w=900" alt="ShopEasy store"></section>
<section id="shop" class="section"><div class="head"><div><p class="muted">OUR COLLECTION</p><h2>Shop products</h2></div><div class="filters"><input id="search" placeholder="Search"><select id="sort"><option value="">Featured</option><option value="low">Price low-high</option><option value="high">Price high-low</option></select></div></div><div id="chips" class="chips"></div><div id="products" class="grid">Loading...</div></section>
<section id="orders" class="section hide"><h2>My Orders</h2><div id="orderList"></div></section>
<section id="admin" class="section hide"><h2>Admin Dashboard</h2><div id="stats" class="stats"></div><h3>Add Product</h3><form id="addProduct" class="filters"><input name="name" placeholder="Name" required><input name="category" placeholder="Category" required><input name="price" type="number" min="0" step=".01" placeholder="Price" required><input name="stock" type="number" min="0" placeholder="Stock" required><input name="image" placeholder="Image URL"><input name="description" placeholder="Description"><button class="green">Add</button></form><h3>Orders</h3><div id="adminOrders"></div><h3>Products</h3><div id="adminProducts"></div></section>
<footer><b>ShopEasy</b><p>Simple finds. Better everyday.</p><small>Internship project demo · Cash on Delivery</small></footer>
<aside id="cart" class="cart"><button id="cartClose" class="close">×</button><h2>Your Cart</h2><div id="cartLines"></div><h3 id="total">Total ₹0</h3><button id="checkoutBtn" class="green">Checkout - COD</button></aside>
<div id="auth" class="modal"><button class="close" data-close="auth">×</button><h2 id="authTitle">Login</h2><form id="authForm"><input id="authName" placeholder="Full name" class="hide"><input id="email" type="email" placeholder="Email" required><input id="password" type="password" placeholder="Password (min 8 characters)" required><button id="authSubmit" class="green">Login</button></form><p id="switchText">New user? <button id="switchBtn" class="soft">Register</button></p><p id="authError" class="error"></p></div>
<div id="checkout" class="modal"><button class="close" data-close="checkout">×</button><h2>Delivery details</h2><form id="checkoutForm"><input name="customerName" placeholder="Full name" required><input name="phone" placeholder="Phone number" required><textarea name="address" placeholder="Full address" required></textarea><button class="green">Place order</button></form><p id="checkoutError" class="error"></p></div>
<script>
const $=s=>document.querySelector(s);let me=null,products=[],cart=JSON.parse(localStorage.getItem('shopEasyCart')||'{}'),cat='All',mode='login';
const cash=n=>'₹'+Number(n).toLocaleString('en-IN');const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
async function api(url,opt={}){let r=await fetch(url,{headers:{'Content-Type':'application/json'},...opt}),d=await r.json();if(!r.ok)throw Error(d.error||'Request failed');return d}
function msg(t){alert(t)}function saveCart(){localStorage.setItem('shopEasyCart',JSON.stringify(cart));drawCart()}
function drawCart(){let a=Object.entries(cart).map(([id,n])=>({p:products.find(p=>p.id==id),n})).filter(x=>x.p);$('#count').textContent=a.reduce((s,x)=>s+x.n,0);$('#cartLines').innerHTML=a.length?a.map(x=>\`<div class="line"><img src="\${esc(x.p.image)}"><div><b>\${esc(x.p.name)}</b><p>\${cash(x.p.price)} × \${x.n}</p><button onclick="changeQty(\${x.p.id},-1)">−</button> \${x.n} <button onclick="changeQty(\${x.p.id},1)">+</button></div></div>\`).join(''):'<p>Cart is empty.</p>';$('#total').textContent='Total '+cash(a.reduce((s,x)=>s+x.p.price*x.n,0))}
function changeQty(id,d){cart[id]=(cart[id]||0)+d;if(cart[id]<=0)delete cart[id];saveCart()}
function add(id){cart[id]=(cart[id]||0)+1;saveCart();msg('Added to cart')}
async function loadProducts(){let q=encodeURIComponent($('#search').value||''),sort=$('#sort').value;products=await api('/api/products?q='+q+'&category='+encodeURIComponent(cat)+'&sort='+sort);let cats=['All',...new Set(products.map(p=>p.category))];$('#chips').innerHTML=cats.map(c=>\`<button class="chip \${c===cat?'active':''}" onclick="setCat('\${esc(c)}')">\${esc(c)}</button>\`).join('');$('#products').innerHTML=products.map(p=>\`<article class="card"><img src="\${esc(p.image)}" alt=""><div class="body"><small>\${esc(p.category)} · Stock \${p.stock}</small><h3>\${esc(p.name)}</h3><p class="muted">\${esc(p.description)}</p><div class="row"><b>\${cash(p.price)}</b><button class="soft" \${p.stock<1?'disabled':''} onclick="add(\${p.id})">Add +</button></div></div></article>\`).join('')||'<p>No products found.</p>';drawCart()}
function setCat(c){cat=c;loadProducts()}
function show(id){$('#'+id).classList.add('open')}function hide(id){$('#'+id).classList.remove('open')}
function updateMe(){$('#welcome').textContent=me?'Hi, '+me.name:'';$('#loginBtn').classList.toggle('hide',!!me);$('#logoutBtn').classList.toggle('hide',!me);$('#ordersLink').classList.toggle('hide',!me);$('#adminLink').classList.toggle('hide',me?.role!=='admin')}
function setMode(m){mode=m;$('#authTitle').textContent=m==='login'?'Login':'Register';$('#authName').classList.toggle('hide',m==='login');$('#authName').required=m==='register';$('#authSubmit').textContent=m==='login'?'Login':'Create account';$('#switchText').innerHTML=m==='login'?'New user? <button id="switchBtn" class="soft">Register</button>':'Already registered? <button id="switchBtn" class="soft">Login</button>';$('#switchBtn').onclick=()=>setMode(mode==='login'?'register':'login');$('#authError').textContent=''}
$('#loginBtn').onclick=()=>{setMode('login');show('auth')};$('#logoutBtn').onclick=async()=>{await api('/api/logout',{method:'POST'});me=null;updateMe();msg('Logged out')};
$('#authForm').onsubmit=async e=>{e.preventDefault();try{let b={email:$('#email').value,password:$('#password').value};if(mode==='register')b.name=$('#authName').value;let d=await api('/api/'+(mode==='login'?'login':'register'),{method:'POST',body:JSON.stringify(b)});me=d.user;updateMe();hide('auth')}catch(x){$('#authError').textContent=x.message}};
$('#cartBtn').onclick=()=>$('#cart').classList.add('open');$('#cartClose').onclick=()=>$('#cart').classList.remove('open');
$('#checkoutBtn').onclick=()=>{if(!Object.keys(cart).length)return msg('Cart is empty');if(!me){$('#cart').classList.remove('open');setMode('login');show('auth');return}$('#cart').classList.remove('open');show('checkout')};
$('#checkoutForm').onsubmit=async e=>{e.preventDefault();try{let f=new FormData(e.target),items=Object.entries(cart).map(([productId,quantity])=>({productId:+productId,quantity}));let d=await api('/api/orders',{method:'POST',body:JSON.stringify({customerName:f.get('customerName'),phone:f.get('phone'),address:f.get('address'),items})});cart={};saveCart();e.target.reset();hide('checkout');msg('Order #'+d.order.id+' placed successfully');loadProducts()}catch(x){$('#checkoutError').textContent=x.message}};
$('#search').oninput=()=>{clearTimeout(window.t);window.t=setTimeout(loadProducts,250)};$('#sort').onchange=loadProducts;
$('#ordersLink').onclick=async e=>{e.preventDefault();$('#orders').classList.remove('hide');$('#admin').classList.add('hide');let a=await api('/api/orders');$('#orderList').innerHTML=a.map(o=>\`<div class="box"><b>Order #\${o.id} · \${cash(o.total)} · \${esc(o.status)}</b><p>\${o.items.map(i=>esc(i.product_name)+' × '+i.quantity).join('<br>')}</p></div>\`).join('')||'No orders yet'};
$('#adminLink').onclick=async()=>{if(me?.role!=='admin')return;$('#admin').classList.remove('hide');$('#orders').classList.add('hide');let s=await api('/api/admin/summary');$('#stats').innerHTML=Object.entries({Products:s.products,Orders:s.orders,Customers:s.customers,Revenue:cash(s.revenue)}).map(([k,v])=>\`<div class="stat">\${k}<b>\${v}</b></div>\`).join('');let os=await api('/api/admin/orders');$('#adminOrders').innerHTML=os.map(o=>\`<div class="box">#\${o.id} \${esc(o.customer_name)} \${cash(o.total)} <select onchange="setStatus(\${o.id},this.value)">\${['Placed','Processing','Shipped','Delivered','Cancelled'].map(v=>\`<option \${v===o.status?'selected':''}>\${v}</option>\`)}</select></div>\`).join('')||'No orders';let ps=await api('/api/products');$('#adminProducts').innerHTML=ps.map(p=>\`<div class="box">\${esc(p.name)} · \${cash(p.price)} <button onclick="removeProduct(\${p.id})">Delete</button></div>\`).join('')};
async function setStatus(id,status){try{await api('/api/admin/orders/'+id,{method:'PATCH',body:JSON.stringify({status})});msg('Order status updated')}catch(e){msg(e.message)}}
async function removeProduct(id){if(confirm('Delete this product?')){await api('/api/admin/products/'+id,{method:'DELETE'});await loadProducts();$('#adminLink').click()}}
$('#addProduct').onsubmit=async e=>{e.preventDefault();let f=new FormData(e.target),b=Object.fromEntries(f);b.price=+b.price;b.stock=+b.stock;try{await api('/api/admin/products',{method:'POST',body:JSON.stringify(b)});e.target.reset();await loadProducts();msg('Product added')}catch(x){msg(x.message)}};
document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>hide(b.dataset.close));
(async()=>{try{let d=await api('/api/me');me=d.user;updateMe();await loadProducts()}catch(e){msg(e.message)}})();
</script></body></html>`;
app.get("/",(req,res)=>res.type("html").send(html));
app.listen(PORT,()=>console.log("ShopEasy running at http://localhost:"+PORT));
