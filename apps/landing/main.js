// 落地页交互：滚动时给顶部导航加玻璃背景，保持页面安静克制。
(function () {
  const nav = document.querySelector(".nav");
  if (!nav) return;
  const update = () => nav.classList.toggle("scrolled", window.scrollY > 12);
  update();
  window.addEventListener("scroll", update, { passive: true });
})();
