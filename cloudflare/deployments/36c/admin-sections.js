const sections = [
  { id: 'member', label: 'Member Access', selector: '#member-pin-admin, #guest-access-admin' },
  { id: 'access', label: 'Admin Access', selector: '#page-access' },
  { id: 'roster', label: 'Roster & Power', selector: '.power-admin' },
  { id: 'scoring', label: 'Scoring', selector: '.admin-grid' },
  { id: 'save', label: 'Save & Byes', selector: '#duel-target-admin' },
  { id: 'leave', label: 'Player Leave', selector: '#duel-admin-context' },
  { id: 'history', label: 'Data History & Restore', selector: '#duel-data-history' },
  { id: 'security', label: 'Security & Activity', selector: '#owner-tools, .admin-activity-open' },
  { id: 'overview', label: 'Overview', selector: '.metrics' }
];

let lastSection;

export function mountAdminSections(main) {
  const heading = main?.querySelector(':scope > .page-head');
  if (!heading || main.querySelector('.local-admin-layout')) return;

  const layout = document.createElement('div');
  layout.className = 'local-admin-layout';
  const tabs = document.createElement('div');
  tabs.className = 'local-admin-tabs';
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', 'Administrator sections');

  const mobile = document.createElement('div');
  mobile.className = 'field local-admin-mobile';
  const label = document.createElement('label');
  label.htmlFor = 'local-admin-section';
  label.textContent = 'Admin section';
  const picker = document.createElement('select');
  picker.id = label.htmlFor;
  picker.className = 'select';
  mobile.append(label, picker);
  layout.append(tabs, mobile);

  const panels = new Map();
  const buttons = [];
  const keys = sections.map(section => section.id);

  function selectSection(id) {
    for (const button of buttons) {
      const selected = button.dataset.section === id;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    for (const [key, panel] of panels) panel.hidden = key !== id;
    picker.value = id;
    lastSection = id;
  }

  for (const { id, label: title } of sections) {
    const button = document.createElement('button');
    button.id = `local-admin-tab-${id}`;
    button.type = 'button';
    button.className = 'btn local-admin-tab';
    button.textContent = title;
    button.dataset.section = id;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', `local-admin-panel-${id}`);
    button.addEventListener('click', () => selectSection(id));
    buttons.push(button);
    tabs.append(button);
    picker.add(new Option(title, id));

    const panel = document.createElement('section');
    panel.id = button.getAttribute('aria-controls');
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', button.id);
    panel.tabIndex = 0;
    panel.className = 'local-admin-panel';
    panels.set(id, panel);
    layout.append(panel);
  }

  picker.addEventListener('change', () => selectSection(picker.value));
  tabs.addEventListener('keydown', event => {
    const index = buttons.indexOf(event.target);
    if (index === -1) return;
    const focus = {
      ArrowLeft: (index + keys.length - 1) % keys.length,
      ArrowRight: (index + 1) % keys.length,
      Home: 0,
      End: keys.length - 1
    }[event.key];
    if (focus === undefined) return;
    event.preventDefault();
    buttons[focus].focus();
    selectSection(keys[focus]);
  });

  function placePanels() {
    for (const node of [...main.children, ...[...panels.values()].flatMap(panel => [...panel.children])]) {
      if (node === layout || node === heading) continue;
      const section = sections.find(({ selector }) => node.matches(selector));
      const destination = section ? panels.get(section.id) : node.parentElement === main ? panels.get('overview') : null;
      if (destination && node.parentElement !== destination) destination.append(node);
    }
  }

  heading.after(layout);
  placePanels();
  selectSection(lastSection ?? (main.querySelector('#member-pin-admin') ? 'member' : 'overview'));

  // Legacy admin modules mount panels asynchronously and may insert beside existing panels.
  const observer = new MutationObserver(changes => {
    if (!layout.isConnected) return observer.disconnect();
    if (changes.some(change => change.target === main || [...panels.values()].includes(change.target))) placePanels();
  });
  observer.observe(main, { childList: true, subtree: true });
}
