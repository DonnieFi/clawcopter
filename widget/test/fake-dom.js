// Minimal DOM stub for offline lifecycle tests of the widget. No dependencies.

export class FakeElement {
  constructor(document, tagName) {
    this.ownerDocument = document;
    this.tagName = tagName.toUpperCase();
    this.children = [];
    this.parent = null;
    this.attributes = new Map();
    this.listeners = new Map();
    this.textContent = "";
    this.className = "";
    this.value = "";
    this.id = "";
    this.namespaceURI = null;
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }

  append(...nodes) {
    for (const node of nodes) {
      if (node.parent) node.parent.children = node.parent.children.filter((child) => child !== node);
      node.parent = this;
      this.children.push(node);
    }
  }

  appendChild(node) {
    this.append(node);
    return node;
  }

  replaceChildren(...nodes) {
    for (const child of this.children) child.parent = null;
    this.children = [];
    this.append(...nodes);
  }

  remove() {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter((child) => child !== this);
    this.parent = null;
  }

  addEventListener(type, listener) {
    const list = this.listeners.get(type) ?? [];
    list.push(listener);
    this.listeners.set(type, list);
  }

  removeEventListener(type, listener) {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(type, list.filter((item) => item !== listener));
  }

  dispatch(type) {
    for (const listener of this.listeners.get(type) ?? []) {
      listener({ type, target: this });
    }
  }
}

export function createFakeDocument() {
  return {
    createElement(tagName) {
      return new FakeElement(this, tagName);
    },
    createElementNS(namespaceURI, tagName) {
      const node = new FakeElement(this, tagName);
      node.namespaceURI = namespaceURI;
      return node;
    },
    insertBefore(newNode, referenceNode) {
      const parent = referenceNode?.parent;
      if (!parent) return;
      const index = parent.children.indexOf(referenceNode);
      parent.children.splice(index, 0, newNode);
      newNode.parent = parent;
    },
  };
}

export function walk(node, visit) {
  visit(node);
  for (const child of node.children ?? []) walk(child, visit);
}

export function findAll(root, predicate) {
  const found = [];
  walk(root, (node) => {
    if (predicate(node)) found.push(node);
  });
  return found;
}

export function findByClass(root, className) {
  return findAll(root, (node) => {
    const value = `${node.className ?? ""} ${node.getAttribute?.("class") ?? ""}`;
    return value.split(/\s+/).includes(className);
  });
}

export function textOf(node) {
  return node.textContent ?? "";
}

export function allText(node) {
  const own = node.textContent ?? "";
  const children = (node.children ?? []).map(allText).join(" ");
  return `${own} ${children}`.trim();
}
