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

// Order cards and chat bubbles, used by the customer chat and the staff assistant.
const ORDER_STEPS = ["processing", "shipped", "delivered"];

function tracker(status) {
  const reached = ORDER_STEPS.indexOf(status);
  return el("div", { class: "tracker" }, ...ORDER_STEPS.map((step, index) =>
    el("span", { class: index <= reached ? "step done" : "step", text: step })));
}

// "extra" is whatever goes under the details of an opened card.
function orderCard(order, open, onToggle, ...extra) {
  const head = el("button", {
    class: "order-head", type: "button", "aria-expanded": open, onclick: onToggle,
  },
    el("span", { class: "order-title" },
      el("strong", { text: order.item }),
      el("small", { text: `#${order.id} · ${niceDate(order.ordered_on)}`
        + (order.who ? ` · ${order.who}` : "") })),
    el("span", { class: "order-side" },
      el("strong", { text: rupees(order.amount) }),
      order.refund_status
        ? badge(`refund ${order.refund_status}`, order.refund_status)
        : badge(order.status, order.status),
      order.final_sale ? badge("final sale", "final-sale") : null));

  if (!open) return el("div", { class: "order" }, head);

  return el("div", { class: "order open" }, head,
    tracker(order.status),
    el("p", { class: "muted", text:
      order.delivered_on ? `Delivered ${niceDate(order.delivered_on)}` : "Not delivered yet" }),
    order.final_sale
      ? el("p", { class: "notice", text: "Final sale: this item cannot be returned or refunded." })
      : null,
    order.refund_reason
      ? el("p", { class: "explanation" }, el("strong", { text: "Refund reason: " }), order.refund_reason)
      : null,
    order.staff_message
      ? el("p", { class: "explanation staff-note" }, el("strong", { text: "Message from staff: " }), order.staff_message)
      : null,
    order.staff_note
      ? el("p", { class: "explanation staff-note" }, el("strong", { text: "Staff note: " }), order.staff_note)
      : null,
    ...extra);
}

// Line drawings for the suggestion cards.
const ICONS = {
  truck: "M3 7h11v9H3zM14 10h4l3 3v3h-7M7 16.5a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6zM17 16.5a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z",
  box: "M12 3l8 4v10l-8 4-8-4V7zM4 7l8 4 8-4M12 11v10",
  book: "M5 4.5c3-1 5.5-.5 7 1.2 1.7-1.6 4.2-2 7-1.1v14.2c-2.8-.8-5.2-.4-7 1.2-1.7-1.5-4.1-1.9-7-1.1zM12 6v13.5",
  refund: "M9 7L5 11l4 4M5 11h9a5 5 0 0 1 0 10h-3",
  chart: "M4 20h16M7 20v-7M12 20V5M17 20v-10",
  clock: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4.5l3 2",
};

function icon(name) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  const path = document.createElementNS(ns, "path");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("class", "ic");
  path.setAttribute("d", ICONS[name]);
  svg.append(path);
  return svg;
}

// The start of a new chat. Each card is [icon, colour, text, action].
function welcome(chat, title, subtitle, cards) {
  const hour = new Date().getHours();
  chat.replaceChildren(el("div", { class: "welcome" },
    el("div", { class: "scribble",
      text: hour < 12 ? "Good morning!" : hour < 17 ? "Good afternoon!" : "Good evening!" }),
    el("h1", { text: title }),
    el("p", { class: "muted", text: subtitle }),
    el("div", { class: "idea-cards" }, ...cards.map(([name, tone, text, action]) =>
      el("button", { class: "idea", type: "button", onclick: action },
        el("span", { class: `tile ${tone}` }, icon(name)),
        el("span", { text }))))));
}

// Shows **bold** words as bold, still without ever using innerHTML.
function setText(node, text) {
  node.replaceChildren(...text.split("**").map((part, i) =>
    i % 2 ? el("strong", { text: part }) : document.createTextNode(part)));
}

function addBubble(chat, text, kind, at = new Date()) {
  chat.querySelector(".welcome")?.remove();
  const time = new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  const bubble = el("div", { class: "bubble" });
  if (kind === "user") bubble.textContent = text;
  else setText(bubble, text);
  chat.append(el("div", { class: `message ${kind}` }, bubble, el("small", { text: time })));
  chat.scrollTop = chat.scrollHeight;
  return bubble;
}

// Fills the "past chats" list. The empty value means a new chat.
function fillHistory(select, chats, current) {
  select.replaceChildren(new Option("New chat", ""), ...chats.map((c) => {
    const day = new Date(c.last_at).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
    return new Option(`${day}: ${c.title}`, c.id);
  }));
  select.value = current || "";
}

function typingDots() {
  return el("span", { class: "typing", "aria-label": "Assistant is typing" },
    el("span", { class: "thinking", text: "Checking the shop's records" }),
    el("i"), el("i"), el("i"));
}

// Colour dots in the top bar, remembered in this browser.
const COLORS = ["violet", "ocean", "sunset", "forest"];

function setColor(color) {
  document.documentElement.dataset.color = color;
  localStorage.setItem("color", color);
}
setColor(localStorage.getItem("color") || "violet");
document.querySelector("nav").prepend(el("div", { class: "colors", title: "Choose a colour" },
  ...COLORS.map((color) => el("button", { type: "button", "data-color": color,
    "aria-label": `${color} colour`, onclick: () => setColor(color) }))));

// Light and dark theme, remembered in this browser.
const root = document.documentElement;
root.dataset.theme = localStorage.getItem("theme")
  || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

document.getElementById("theme").onclick = () => {
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  localStorage.setItem("theme", root.dataset.theme);
};
