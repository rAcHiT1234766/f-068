import { Bowl } from "../../components/ui/Brand.tsx";

export function MenuLoading() {
  return (
    <div className="menu-loading">
      <p role="status">
        <Bowl /> Finding dishes…
      </p>
      <div className="choices" aria-hidden="true">
        {[0, 1, 2].map((key) => (
          <div key={key} className="dish placeholder">
            <div className="dish-cover">
              <div className="food-art" />
            </div>
            <div className="dish-body">
              <span />
              <span />
              <span />
            </div>
            <div className="dish-side">
              <span />
              <span />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
