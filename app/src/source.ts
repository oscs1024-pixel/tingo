/* 识别模型从哪儿下：国内镜像还是官方源，让用户选，记在本机。
   首页、新手引导、设置 → 识别模型 三个下载入口共用。 */

import { lang, t } from "./i18n";
import { $$ } from "./dom";
import { S } from "./state";

export type Source = "cn" | "github";

const KEY = "tingo.modelSource";

export function modelSource(): Source {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "cn" || v === "github") return v;
  } catch {
    /* 没有本地存储就按界面语言 */
  }
  return lang() === "en" ? "github" : "cn";
}

function setModelSource(v: Source): void {
  try {
    localStorage.setItem(KEY, v);
  } catch {
    /* 记不住也能用，只是下次还按默认 */
  }
}

/** 首次下载的大小（MB），按选的线路 */
export const sourceSizeMb = (src: Source = modelSource()): number =>
  src === "cn" ? S.env?.models_size_mb_cn ?? S.env?.models_size_mb ?? 645 : S.env?.models_size_mb ?? 644;

/** 下载请求带上线路 */
export const downloadInit = (): RequestInit & { json: unknown } => ({ json: { source: modelSource() } });

const hint = (src: Source): string =>
  src === "cn"
    ? t("国内线路使用 hf-mirror 和 ModelScope 等镜像。", "Uses mirrors such as hf-mirror and ModelScope in mainland China.")
    : t("从 Hugging Face 和 GitHub 等官方源下载。", "Downloads from original sources such as Hugging Face and GitHub.");

export function sourcePicker(): string {
  const cur = modelSource();
  return `
    <div class="src-pick">
      <span>${t("下载线路", "Download from")}</span>
      <div class="seg fit">
        <button data-src="cn" class="${cur === "cn" ? "on" : ""}">${t("国内镜像", "China mirror")}</button>
        <button data-src="github" class="${cur === "github" ? "on" : ""}">${t("官方源", "Original source")}</button>
      </div>
      <small id="srcHint">${hint(cur)}</small>
    </div>`;
}

/** 切换线路后调 `onChange`，用来刷新显示的大小 */
export function bindSourcePicker(root: ParentNode, onChange?: (src: Source) => void): void {
  $$<HTMLButtonElement>(".src-pick [data-src]", root).forEach(
    (b) =>
      (b.onclick = () => {
        const src = b.dataset.src as Source;
        setModelSource(src);
        $$<HTMLButtonElement>(".src-pick [data-src]", root).forEach((x) => x.classList.toggle("on", x === b));
        $$<HTMLElement>(".src-pick #srcHint", root).forEach((h) => (h.textContent = hint(src)));
        onChange?.(src);
      }),
  );
}
