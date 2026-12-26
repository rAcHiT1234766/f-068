export const money = (n: number) => "₹" + n.toLocaleString("en-IN");
export const source = (s: string) =>
  s === "city_estimate" ? "city estimate" : "your coordinates";
export const formatTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", {
    hour: "numeric",
    minute: "2-digit",
  });
