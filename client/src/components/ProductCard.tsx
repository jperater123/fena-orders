import type { Product } from "../types/product";
import { formatCurrency } from "../utils/currency";

interface ProductCardProps {
  product: Product;
}

function ProductCard({ product }: ProductCardProps) {
  const isInStock = product.inStock > 0;

  const stockLabel = isInStock
    ? `${product.inStock} in stock`
    : product.allowSellingWhenOutOfStock
      ? "Backorder available"
      : "Out of stock";

  const stockColor = isInStock
    ? "bg-green-100 text-green-700"
    : product.allowSellingWhenOutOfStock
      ? "bg-amber-100 text-amber-700"
      : "bg-red-100 text-red-700";

  return (
    <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <span className="text-xs font-medium uppercase text-slate-500">
        {product.category || "Uncategorized"}
      </span>

      <h2 className="mt-2 text-lg font-semibold text-slate-900">
        {product.name}
      </h2>

      <p className="mt-2 flex-1 text-sm text-slate-500">
        {product.shortDescription}
      </p>

      <div className="my-4 border-t border-slate-200" />

      <div className="space-y-2">
        <p className="text-sm text-slate-500">
          GBP:{" "}
          <span className="font-semibold text-slate-900">
            {product.priceList.gbpMinor !== undefined
              ? formatCurrency(product.priceList.gbpMinor, "GBP")
              : "Unavailable"}
          </span>
        </p>

        <p className="text-sm text-slate-500">
          EUR:{" "}
          <span className="font-semibold text-slate-900">
            {product.priceList.eurMinor !== undefined
              ? formatCurrency(product.priceList.eurMinor, "EUR")
              : "Unavailable"}
          </span>
        </p>

        <p className="text-xs text-slate-400">
          Prices exclude VAT
        </p>
      </div>

      <div className="mt-4">
        <span className={`rounded-full px-3 py-1 text-xs font-medium ${stockColor}`}>
          {stockLabel}
        </span>
      </div>
    </div>
  );
}

export default ProductCard;