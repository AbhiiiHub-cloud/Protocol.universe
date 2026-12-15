const dateElement = document.getElementById("current-date");
const now = new Date();

dateElement.textContent = new Intl.DateTimeFormat("en", {
  weekday: "long",
  month: "long",
  day: "numeric",
  year: "numeric",
}).format(now);

const menuButton = document.getElementById("menu-button");
const mainNav = document.getElementById("main-nav");

menuButton.addEventListener("click", () => {
  const isOpen = mainNav.classList.toggle("open");
  menuButton.setAttribute("aria-expanded", String(isOpen));
  mainNav.scrollIntoView({ behavior: "smooth", block: "start" });
});

const themeButton = document.getElementById("theme-button");
themeButton.addEventListener("click", () => {
  document.body.classList.toggle("dark");
  localStorage.setItem("protocol-theme", document.body.classList.contains("dark") ? "dark" : "light");
});

if (localStorage.getItem("protocol-theme") === "dark") {
  document.body.classList.add("dark");
}

const tickerTrack = document.querySelector(".ticker-track");
const pauseButton = document.getElementById("pause-ticker");
pauseButton.addEventListener("click", () => {
  const paused = tickerTrack.style.animationPlayState === "paused";
  tickerTrack.style.animationPlayState = paused ? "running" : "paused";
  pauseButton.querySelector(".pause-bars").style.borderLeftWidth = paused ? "2px" : "0";
  pauseButton.querySelector(".pause-bars").style.borderRightWidth = paused ? "2px" : "0";
  pauseButton.setAttribute("aria-label", paused ? "Pause live updates" : "Resume live updates");
});

const searchOverlay = document.getElementById("search-overlay");
const searchInput = document.getElementById("search-input");
const searchStatus = document.getElementById("search-status");

function closeSearch() {
  searchOverlay.classList.remove("open");
  searchOverlay.setAttribute("aria-hidden", "true");
  document.getElementById("search-button").focus();
}

document.getElementById("search-button").addEventListener("click", () => {
  searchOverlay.classList.add("open");
  searchOverlay.setAttribute("aria-hidden", "false");
  setTimeout(() => searchInput.focus(), 100);
});

document.getElementById("close-search").addEventListener("click", closeSearch);

searchOverlay.addEventListener("click", (event) => {
  if (event.target === searchOverlay) closeSearch();
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && searchOverlay.classList.contains("open")) closeSearch();
});

document.getElementById("search-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const term = searchInput.value.trim();
  searchStatus.textContent = term
    ? `Showing the latest coverage for "${term}" across Protocol.Universe`
    : "Enter a topic to search.";
});

document.querySelectorAll(".main-nav a").forEach((link) => {
  link.addEventListener("click", (event) => {
    event.preventDefault();
    document.querySelectorAll(".main-nav a").forEach((item) => item.classList.remove("active"));
    link.classList.add("active");
    const category = link.dataset.category;
    document.querySelector(category === "Top Stories" ? "#top" : "#latest").scrollIntoView({ behavior: "smooth" });
  });
});

const storyGrid = document.getElementById("story-grid");
document.getElementById("next-stories").addEventListener("click", () => {
  storyGrid.append(storyGrid.firstElementChild);
});
document.getElementById("prev-stories").addEventListener("click", () => {
  storyGrid.prepend(storyGrid.lastElementChild);
});
