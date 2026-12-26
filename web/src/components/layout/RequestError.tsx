export function RequestError({
  error,
  refresh,
  hasOrders,
  pastOrders,
  browse,
}: {
  error: string;
  refresh: () => void;
  hasOrders: boolean;
  pastOrders: () => void;
  browse: () => void;
}) {
  return (
    <div role="alert" tabIndex={-1} id="failure" className="alert">
      <span>{error}</span>
      <button className="text" onClick={refresh}>
        Refresh
      </button>
      {hasOrders && (
        <button className="text" onClick={pastOrders}>
          Check orders
        </button>
      )}
      <button className="text" onClick={browse}>
        Browse menu
      </button>
    </div>
  );
}
