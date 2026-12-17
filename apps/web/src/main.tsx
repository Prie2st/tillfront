import { Buffer } from "buffer";
// The Stellar SDK uses Node's Buffer; provide it in the browser before anything else loads.
(globalThis as unknown as { Buffer: typeof Buffer }).Buffer = Buffer;

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, NavLink, Route, Routes } from "react-router-dom";
import { Home } from "./pages/Home";
import { Merchant } from "./pages/Merchant";
import { Sale } from "./pages/Sale";
import { Pay } from "./pages/Pay";
import { Lend } from "./pages/Lend";
import { Receipt } from "./pages/Receipt";
import { Terminal } from "./pages/Terminal";
import "./styles.css";

function App() {
  return (
    <BrowserRouter>
      <header className="top">
        <NavLink to="/" className="brand">
          Till<span>front</span>
        </NavLink>
        <nav>
          <NavLink to="/merchant">Merchant</NavLink>
          <NavLink to="/lend">Lend</NavLink>
          <span className="testnet">testnet</span>
        </nav>
      </header>
      <main>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/merchant" element={<Merchant />} />
          <Route path="/merchant/sale" element={<Sale />} />
          <Route path="/pay/:till/:order" element={<Pay />} />
          <Route path="/receipt/:till/:order" element={<Receipt />} />
          <Route path="/terminal/:till" element={<Terminal />} />
          <Route path="/lend" element={<Lend />} />
          <Route path="*" element={<Home />} />
        </Routes>
      </main>
    </BrowserRouter>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
