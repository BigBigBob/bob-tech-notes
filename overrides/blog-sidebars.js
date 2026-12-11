(() => {
  const toggles = document.getElementById('blog-sidebar-toggles');
  const layout = toggles?.closest('.md-main__inner');
  if (!layout || layout.querySelector('.blog-landing, .blog-article-list')) return;

  for (const button of toggles.content.querySelectorAll('[data-blog-sidebar]')) {
    const side = button.dataset.blogSidebar;
    const sidebar = layout.querySelector(`:scope > .md-sidebar--${side}`);
    const panel = sidebar?.querySelector(':scope > .md-sidebar__scrollwrap');
    if (!panel?.querySelector('a[href]')) continue;

    panel.id ||= `blog-sidebar-panel-${side}`;
    button.setAttribute('aria-controls', panel.id);
    const storageKey = `shianpages:hide-sidebar:${side}`;
    let collapsed = false;
    try {
      collapsed = localStorage.getItem(storageKey) === 'true';
    } catch {
      // Storage can be unavailable in a private or embedded browser.
    }

    function update() {
      const label = collapsed ? button.dataset.showLabel : button.dataset.hideLabel;
      layout.toggleAttribute(`data-blog-hide-${side}`, collapsed);
      button.setAttribute('aria-expanded', String(!collapsed));
      button.setAttribute('aria-label', label);
      button.title = label;
    }

    button.addEventListener('click', () => {
      collapsed = !collapsed;
      update();
      try {
        localStorage.setItem(storageKey, String(collapsed));
      } catch {
        // The current page's layout still works without storage.
      }
    });
    update();
    sidebar.prepend(button);
  }
})();
