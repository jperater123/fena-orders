import { Link, Outlet } from "react-router-dom";

function MainLayout() {
  return (
    <div className="min-h-screen bg-slate-100">
      <nav className="flex gap-6 bg-white p-4 shadow-sm">
        <h1 className="font-bold text-blue-600">
          Fena Orders
        </h1>

        <Link to="/">Products</Link>
        <Link to="/checkout">Checkout</Link>
        <Link to="/orders">Orders</Link>
      </nav>

      <main className="p-6">
        <Outlet />
      </main>
    </div>
  );
}

export default MainLayout;