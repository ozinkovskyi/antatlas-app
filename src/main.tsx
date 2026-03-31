import { createRoot } from "react-dom/client";
import { ClerkProvider } from "@clerk/clerk-react";
import App from "./App.tsx";
import "./index.css";

const PUBLISHABLE_KEY = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;

if (!PUBLISHABLE_KEY) {
  throw new Error("Missing VITE_CLERK_PUBLISHABLE_KEY — add it to .env.local");
}

const saved = localStorage.getItem("theme");
const isDark = saved ? saved === "dark" : true;
document.documentElement.classList.toggle("dark", isDark);

const savedDensity = localStorage.getItem("density");
if (savedDensity && savedDensity !== "default") {
  document.documentElement.classList.add(`density-${savedDensity}`);
}

createRoot(document.getElementById("root")!).render(
  <ClerkProvider publishableKey={PUBLISHABLE_KEY}>
    <App />
  </ClerkProvider>,
);
