const query = new URLSearchParams(location.search);
const by = (id) => document.getElementById(id);
by("problem").textContent = query.get("problem") ?? "";
by("address").value = (query.get("team") ?? "").replace(/^https:\/\//, "");

async function go(where, button, words) {
  for (const item of document.querySelectorAll("button")) item.disabled = true;
  button.textContent = words;
  by("problem").textContent = "";
  await window.crowdDesktop.go(where);
}
by("local").addEventListener("click", (event) => go("local", event.currentTarget, "Starting…"));
by("team").addEventListener("submit", (event) => {
  event.preventDefault();
  const address = by("address").value.trim();
  if (address) void go(address, event.currentTarget.querySelector("button"), "Opening…");
});
