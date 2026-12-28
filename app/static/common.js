// Helpers shared by the chat page and the staff page.

// Builds an element. Text is always set as text, so data can never run as code.
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key === "class") node.className = value;
    else if (key === "text") node.textContent = value;
    else if (key.startsWith("on")) node[key] = value;
    else node.setAttribute(key, value);
  }
  node.append(...children.filter((child) => child !== null && child !== undefined));
  return node;
}

const rupees = (amount) => "₹" + Number(amount).toLocaleString("en-IN");

const initials = (name) => name.split(" ").map((part) => part[0]).join("").slice(0, 2);

const niceDate = (value) =>
  value ? new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "";

function badge(text, kind) {
  return el("span", { class: `badge ${kind}`, text });
}

// Light and dark theme, remembered in this browser.
const root = document.documentElement;
root.dataset.theme = localStorage.getItem("theme")
  || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

document.getElementById("theme").onclick = () => {
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  localStorage.setItem("theme", root.dataset.theme);
};
