(function () {
  'use strict';

  function el(elOrId) {
    return typeof elOrId === 'string' ? document.getElementById(elOrId) : elOrId;
  }

  var Dom = {
    setText: function (elOrId, text) {
      var node = el(elOrId);
      if (node) node.textContent = text;
    },

    setAttr: function (elOrId, attr, value) {
      var node = el(elOrId);
      if (node) node.setAttribute(attr, value);
    },

    show: function (elOrId) {
      var node = el(elOrId);
      if (node) node.style.display = '';
    },

    hide: function (elOrId) {
      var node = el(elOrId);
      if (node) node.style.display = 'none';
    },

    addClass: function (elOrId, cls) {
      var node = el(elOrId);
      if (node) node.classList.add(cls);
    },

    removeClass: function (elOrId, cls) {
      var node = el(elOrId);
      if (node) node.classList.remove(cls);
    },

    createEl: function (tag, props, children) {
      props = props || {};
      children = children || [];
      var node = document.createElement(tag);
      Object.keys(props).forEach(function (k) {
        if (k === 'className') { node.className = props[k]; }
        else if (k === 'textContent') { node.textContent = props[k]; }
        else { node.setAttribute(k, props[k]); }
      });
      children.forEach(function (child) {
        if (typeof child === 'string') {
          node.appendChild(document.createTextNode(child));
        } else if (child) {
          node.appendChild(child);
        }
      });
      return node;
    },

    showError: function (elOrId, message) {
      var node = el(elOrId);
      if (!node) return;
      node.textContent = message;
      node.setAttribute('role', 'alert');
      node.className = node.className.replace(/\b(error|info)\b/g, '').trim();
      node.classList.add('error');
      node.style.display = 'block';
    },

    showInfo: function (elOrId, message) {
      var node = el(elOrId);
      if (!node) return;
      node.textContent = message;
      node.setAttribute('role', 'alert');
      node.className = node.className.replace(/\b(error|info)\b/g, '').trim();
      node.classList.add('info');
      node.style.display = 'block';
    },

    hideMsg: function (elOrId) {
      var node = el(elOrId);
      if (!node) return;
      node.textContent = '';
      node.style.display = 'none';
      node.classList.remove('error', 'info');
      node.removeAttribute('role');
    },

    setDisabled: function (elOrId, disabled) {
      var node = el(elOrId);
      if (!node) return;
      if (disabled) {
        node.disabled = true;
        node.setAttribute('aria-busy', 'true');
      } else {
        node.disabled = false;
        node.removeAttribute('aria-busy');
      }
    },
  };

  window.KPYApp = window.KPYApp || {};
  window.KPYApp.Dom = Dom;
})();
