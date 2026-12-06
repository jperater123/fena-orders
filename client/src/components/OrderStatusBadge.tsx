const statuses = {
  PENDING_PAYMENT: { label: "Pending payment", color: "bg-amber-100 text-amber-900" },
  PENDING: { label: "Pending", color: "bg-amber-100 text-amber-900" },
  PAID: { label: "Paid", color: "bg-green-100 text-green-900" },
  SUCCEEDED: { label: "Succeeded", color: "bg-green-100 text-green-900" },
  SENT: { label: "Sent", color: "bg-green-100 text-green-900" },
  REFUNDED: { label: "Refunded", color: "bg-blue-100 text-blue-900" },
  PROCESSING: { label: "Processing", color: "bg-blue-100 text-blue-900" },
  EXPIRED: { label: "Expired", color: "bg-slate-100 text-slate-800" },
  FAILED: { label: "Failed", color: "bg-red-100 text-red-900" },
  CLAIM_EXPIRED: { label: "Claim expired", color: "bg-amber-100 text-amber-900" },
} as const;

export default function OrderStatusBadge({ status }: { status: keyof typeof statuses }) {
  const { label, color } = statuses[status];
  return <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium ${color}`}>{label}</span>;
}
