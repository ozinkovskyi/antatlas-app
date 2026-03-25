import { createRoot } from "react-dom/client";
import App from "./App.tsx";
import "./index.css";

const saved = localStorage.getItem("theme");
const isDark = saved ? saved === "dark" : true;
document.documentElement.classList.toggle("dark", isDark);

const savedDensity = localStorage.getItem("density");
if (savedDensity && savedDensity !== "default") {
  document.documentElement.classList.add(`density-${savedDensity}`);
}

createRoot(document.getElementById("root")!).render(<App />);
