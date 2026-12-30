import { createRoot, hydrateRoot } from "react-dom/client";
import { HelmetProvider } from "react-helmet-async";
import App from "./App.tsx";
import "./index.css";

// Each page sets these head tags itself (PageMeta). Any generic copy left in index.html
// would come first and win with link-preview readers, so it is removed.
document.head
  .querySelectorAll(
    'meta[name="description"]:not([data-rh]), meta[name="robots"]:not([data-rh]), meta[name^="twitter:"]:not([data-rh]), meta[property="og:title"]:not([data-rh]), meta[property="og:description"]:not([data-rh]), meta[property="og:url"]:not([data-rh]), meta[property^="og:image"]:not([data-rh])',
  )
  .forEach((tag) => tag.remove());

const root = document.getElementById("root")!;
const app = (
  <HelmetProvider>
    <App />
  </HelmetProvider>
);

// A page built as HTML (scripts/prerender.tsx) is taken over in place; index.html clears
// that HTML first when it was served for a different address.
if (root.hasAttribute("data-prerendered") && root.firstChild) hydrateRoot(root, app);
else createRoot(root).render(app);
