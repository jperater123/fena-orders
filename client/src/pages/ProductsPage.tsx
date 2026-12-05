import { useEffect, useState } from "react";
import { getProducts } from "../services/product.service";
import type { Product } from "../types/product";
import ProductCard from "../components/ProductCard";

function ProductsPage() {
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;

    async function loadProducts() {
      try {
        const data = await getProducts();
        if (active) setProducts(data);
      } catch {
        if (active) setError("Unable to load products. Please try again.");
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadProducts();

    return () => {
      active = false;
    };
  }, [attempt]);

  function retry() {
    setLoading(true);
    setError("");
    setAttempt((previous) => previous + 1);
  }

  return (
    <div className="mx-auto max-w-7xl">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">
          Products
        </h1>

        <p className="mt-1 text-sm text-slate-500">
          Browse available products and pricing.
        </p>
      </div>

      {loading ? (
        <div className="py-12 text-center text-slate-500">
          Loading products...
        </div>
      ) : error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 p-5">
          <p className="text-red-600">{error}</p>

          <button
            onClick={retry}
            className="mt-3 rounded-lg bg-red-600 px-4 py-2 text-sm text-white"
          >
            Try again
          </button>
        </div>
      ) : products.length === 0 ? (
        <div className="rounded-lg bg-white p-12 text-center text-slate-500">
          No products available.
        </div>
      ) : (
        <>
          <p className="mb-4 text-sm text-slate-500">
            {products.length} products found
          </p>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {products.map((product) => (
              <ProductCard
                key={product.id}
                product={product}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export default ProductsPage;
