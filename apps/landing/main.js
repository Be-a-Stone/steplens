// 落地页交互：滚动时给顶部导航加玻璃背景；点击演示窗口里的步骤可切换预览。
(function () {
  const nav = document.querySelector(".nav");
  if (nav) {
    const update = () => nav.classList.toggle("scrolled", window.scrollY > 12);
    update();
    window.addEventListener("scroll", update, { passive: true });
  }

  const steps = Array.from(document.querySelectorAll(".mock-step"));
  const shot = document.querySelector(".mock-shot");
  if (!steps.length || !shot) return;

  const STEPS = {
    1: {
      title: "点击「导出」",
      desc: "在右上角工具栏找到导出按钮。",
      label: "注意这里",
    },
    2: {
      title: "选择报表周期",
      desc: "在弹窗中选择本月报表。",
      label: "选择本月",
    },
    3: {
      title: "按下 Ctrl+S",
      desc: "使用快捷键保存当前文档。",
      label: "Ctrl+S 保存",
    },
    4: {
      title: "滚动页面",
      desc: "向下滚动查看其余内容。",
      label: "继续下滑",
    },
  };

  const badge = document.querySelector(".mock-heading span");
  const headingTitle = document.querySelector(".mock-step-title");
  const titleInput = document.querySelector(".mock-title-input");
  const descInput = document.querySelector(".mock-desc-input");
  const overlayText = document.querySelector(".ov-text");

  function selectStep(step) {
    const data = STEPS[step];
    if (!data) return;
    steps.forEach((btn) => {
      const active = btn.dataset.step === String(step);
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-pressed", String(active));
    });
    shot.dataset.step = String(step);
    if (badge) badge.textContent = `步骤 ${step}`;
    if (headingTitle) headingTitle.textContent = data.title;
    if (titleInput) titleInput.textContent = data.title;
    if (descInput) descInput.textContent = data.desc;
    if (overlayText) overlayText.textContent = data.label;
  }

  steps.forEach((btn) => {
    btn.addEventListener("click", () => {
      const step = Number(btn.dataset.step);
      if (step) selectStep(step);
    });
  });
})();
