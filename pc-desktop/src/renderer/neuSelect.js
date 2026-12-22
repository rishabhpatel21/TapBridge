// Replaces the browser's own dropdown list, which cannot be themed, with a soft UI one.
// The native <select> stays in the page (hidden) and remains the source of truth, so the rest
// of the renderer keeps reading and writing `select.value` and listening for `change`.
(function () {
  var OPEN_CLASS = 'open';

  function enhance(select) {
    if (select.dataset.neuSelect === 'on') return;
    select.dataset.neuSelect = 'on';

    var wrap = document.createElement('div');
    wrap.className = 'neu-select';
    var button = document.createElement('button');
    button.type = 'button';
    button.className = 'neu-select-btn';
    button.setAttribute('aria-haspopup', 'listbox');
    button.setAttribute('aria-expanded', 'false');
    var label = document.createElement('span');
    var chevron = document.createElement('span');
    chevron.className = 'neu-select-chevron';
    chevron.setAttribute('aria-hidden', 'true');
    button.append(label, chevron);
    var list = document.createElement('ul');
    list.className = 'neu-select-list';
    list.setAttribute('role', 'listbox');
    list.hidden = true;

    select.parentNode.insertBefore(wrap, select);
    wrap.append(button, list, select);
    select.classList.add('neu-select-native');
    select.tabIndex = -1;
    select.setAttribute('aria-hidden', 'true');

    var options = Array.prototype.slice.call(select.options);
    var items = options.map(function (option) {
      var item = document.createElement('li');
      item.setAttribute('role', 'option');
      item.dataset.value = option.value;
      item.textContent = option.textContent;
      item.addEventListener('click', function () {
        choose(option.value);
        close();
        button.focus();
      });
      list.appendChild(item);
      return item;
    });

    function sync() {
      var selected = select.selectedIndex >= 0 ? select.options[select.selectedIndex] : null;
      label.textContent = selected ? selected.textContent : '';
      items.forEach(function (item) {
        var on = selected !== null && item.dataset.value === selected.value;
        item.classList.toggle('selected', on);
        item.setAttribute('aria-selected', String(on));
      });
    }

    function choose(value) {
      if (select.value === value) return;
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }

    function open() {
      list.hidden = false;
      wrap.classList.add(OPEN_CLASS);
      button.setAttribute('aria-expanded', 'true');
    }
    function close() {
      list.hidden = true;
      wrap.classList.remove(OPEN_CLASS);
      button.setAttribute('aria-expanded', 'false');
    }
    function step(delta) {
      var next = Math.min(options.length - 1, Math.max(0, select.selectedIndex + delta));
      choose(options[next].value);
    }

    button.addEventListener('click', function () {
      if (list.hidden) open();
      else close();
    });
    button.addEventListener('keydown', function (event) {
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        step(1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        step(-1);
      } else if (event.key === 'Escape') {
        close();
      }
    });
    document.addEventListener('click', function (event) {
      if (!wrap.contains(event.target)) close();
    });

    // Code that sets select.value (for example when settings load) must refresh the label.
    var descriptor = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
    Object.defineProperty(select, 'value', {
      get: function () {
        return descriptor.get.call(this);
      },
      set: function (next) {
        descriptor.set.call(this, next);
        sync();
      }
    });
    select.addEventListener('change', sync);
    sync();
  }

  document.querySelectorAll('select.input').forEach(enhance);
})();
