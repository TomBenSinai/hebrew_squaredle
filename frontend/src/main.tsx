import "./lib/migrateStorage";   // first: the stores read their keys on import
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import "./styles/global.css";
import "./styles/skins.css";
import App from "./App";

// the admin panel, loaded only at its own address: players never download it
const Admin = lazy(() => import("./admin/Admin"));
const admin = /^\/admin\/?$/.test(location.pathname);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {admin ? <Suspense><Admin /></Suspense> : <App />}
  </StrictMode>,
);
