import React from "react";
import { createRoot } from "react-dom/client";
import DashboardGlobeUI from "./DashboardGlobeUI.jsx";
import "./index.css";

createRoot(document.getElementById("root")).render(
  <React.StrictMode>
    <DashboardGlobeUI />
  </React.StrictMode>
);
