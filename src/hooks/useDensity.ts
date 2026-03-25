import { useState, useEffect } from "react";

export type Density = "compact" | "default" | "comfortable";

export function useDensity() {
  const [density, setDensity] = useState<Density>(() => {
    return (localStorage.getItem("density") as Density) ?? "default";
  });

  useEffect(() => {
    const html = document.documentElement;
    html.classList.remove("density-compact", "density-comfortable");
    if (density !== "default") html.classList.add(`density-${density}`);
    localStorage.setItem("density", density);
  }, [density]);

  return { density, setDensity };
}
