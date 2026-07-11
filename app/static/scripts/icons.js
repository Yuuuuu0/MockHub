/** 返回引用页面内 SVG sprite 的统一图标标记。 */
export function iconMarkup(name, className = 'icon') {
  return `<svg class="${className}" aria-hidden="true"><use href="#icon-${name}"></use></svg>`;
}
