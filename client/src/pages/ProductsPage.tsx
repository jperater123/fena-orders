import { useEffect, useState } from "react";
import { apiRequest } from "../services/api";
import type { HealthResponse } from "../types/health";

function ProductsPage() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    apiRequest<HealthResponse>("/health")
      .then((data) => setHealth(data))
      .catch(() => setError("Unable to connect to the backend"))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div>
      <h1 className="text-2xl font-bold">Products Page</h1>

      <div className="mt-4 rounded-lg bg-white p-4 shadow-sm">
        <h2 className="mb-2 font-semibold">System Status</h2>

        {loading && <p>Checking connection...</p>}

        {error && <p className="text-red-600">{error}</p>}

        {health && (
          <div className="text-green-600">
            <p>API Status: {health.status}</p>
            <p>Database: {health.database}</p>
          </div>
        )}
      </div>
    </div>
  );
}

export default ProductsPage;