import { memo, useEffect, useRef, useState } from "react";
import { Soup } from "lucide-react";
import mains from "../../assets/illustrations/mains.webp";
import mainsSmall from "../../assets/illustrations/mains-small.webp";
import sides from "../../assets/illustrations/sides.webp";
import sidesSmall from "../../assets/illustrations/sides-small.webp";
import specials from "../../assets/illustrations/specials.webp";
import specialsSmall from "../../assets/illustrations/specials-small.webp";

// Each locally bundled sheet has four rows of four dish illustrations.
// Portion sizes share an image. Nutrition and dietary labels come from the menu.
const sheets = {
  mains: [
    "Mysore Masala Dosa",
    "Kadai Paneer",
    "Chole Bhature",
    "Dal Makhani",
    "Chilli Paneer",
    "Paneer Butter Masala",
    "Butter Chicken",
    "Chettinad Chicken",
    "Hyderabadi Chicken Biryani",
    "Veg Dum Biryani",
    "Paneer Biryani",
    "Egg Biryani",
    "Veg Hakka Noodles",
    "Schezwan Fried Rice",
    "Veg Manchurian",
    "Kung Pao Chicken",
  ],
  sides: [
    "Rava Upma",
    "Idli Sambar",
    "Medu Vada",
    "Lemon Rice",
    "Pav Bhaji",
    "Vada Pav",
    "Pani Puri",
    "Dabeli",
    "Bhel Puri",
    "Chicken Kathi Roll",
    "Sprouts Chaat",
    "Paneer Tikka Salad",
    "Millet Khichdi",
    "Grilled Chicken Bowl",
    "Quinoa Salad",
    "Egg Fried Rice",
  ],
  specials: [
    "Rasmalai",
    "Fruit Custard",
    "Peanut Chikki",
    "Gulab Jamun",
    "Chocolate Brownie",
    "Jeera Rice",
    "Aloo Paratha",
    "Rogan Josh",
    "Veg Thali",
    "Fish Fry",
    "Crab Masala",
    "Prawn Curry",
    "Mutton Biryani",
    "Masala Dosa",
  ],
};

const images = {
  mains: [mainsSmall, mains],
  sides: [sidesSmall, sides],
  specials: [specialsSmall, specials],
};
const dishes = new Map(
  (Object.keys(sheets) as (keyof typeof sheets)[]).flatMap((sheet) =>
    sheets[sheet].map(
      (name, index) =>
        [
          name,
          {
            sheet,
            left: -(index % 4) * 100 + "%",
            top: -Math.floor(index / 4) * 100 + "%",
          },
        ] as const,
    ),
  ),
);

export const FoodArt = memo(function FoodArt({
  name,
  defer = false,
}: {
  name: string;
  defer?: boolean;
}) {
  const art = dishes.get(name.split(" (")[0]);
  const frame = useRef<HTMLDivElement>(null);
  const [near, show] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!failed) return;
    const retry = () => setFailed(false);
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [failed]);
  const pending = defer && !near && typeof IntersectionObserver !== "undefined";
  useEffect(() => {
    if (!pending || !frame.current) return;
    // Reserve the full frame, but don't fetch an entire sheet for a dish
    // several rows below the fold. Start just before it scrolls into view.
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) show(true);
      },
      { rootMargin: "56px 0px" },
    );
    observer.observe(frame.current);
    return () => observer.disconnect();
  }, [pending]);
  return (
    <div className="food-art" ref={frame} aria-hidden="true">
      {failed || !art ? (
        <Soup size={28} aria-hidden />
      ) : (
        !pending && (
          <span data-sheet={art.sheet}>
            <picture>
              <source
                media="(max-width: 38rem), (max-resolution: 1.25dppx)"
                srcSet={images[art.sheet][0]}
              />
              <img
                src={images[art.sheet][1]}
                alt=""
                draggable={false}
                style={{ left: art.left, top: art.top }}
                onError={() => setFailed(true)}
              />
            </picture>
          </span>
        )
      )}
    </div>
  );
});
