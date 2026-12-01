/**
 * Amazon soft interstitial vs real CAPTCHA.
 *
 * `inspectAmazonChallenge` is injected with chrome.scripting.executeScript, so it must stay
 * fully self-contained (no imports, no module-scope references).
 *
 * - "I am human" + "Continue shopping" is a normal page click, not captcha-solving.
 * - Character/image CAPTCHA (#captchacharacters, validateCaptcha, "enter the characters you see below")
 *   stays a hard block. The "sorry, we just need to make sure you're not a robot" sentence alone is
 *   not a hard block when those two controls are present and clickable.
 */

export type AmazonChallengeKind = "none" | "character_captcha" | "human_continue" | "blocked";

export type AmazonChallenge = {
  kind: AmazonChallengeKind;
  message: string;
  clicked?: boolean;
  checked?: boolean;
  continued?: boolean;
};

export async function inspectAmazonChallenge(mode: "classify" | "click" = "classify"): Promise<AmazonChallenge> {
  const doc = document;
  const clean = (value: string | null | undefined) => (value ?? "").replace(/\s+/g, " ").trim();
  const bodyText = doc.body ? clean((doc.body as HTMLElement).innerText ?? doc.body.textContent ?? "") : "";
  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const usable = (node: Element | null): node is HTMLElement => {
    if (!node || !(node instanceof HTMLElement)) return false;
    const input = node as HTMLInputElement;
    if (input.disabled) return false;
    if (node.getAttribute("aria-disabled") === "true") return false;
    if (node.hasAttribute("hidden") || node.getAttribute("aria-hidden") === "true") return false;
    const style = node.ownerDocument.defaultView?.getComputedStyle(node);
    if (style && (style.display === "none" || style.visibility === "hidden" || style.opacity === "0")) return false;
    return true;
  };

  const hasCharacterCaptcha =
    Boolean(doc.querySelector("#captchacharacters, form[action*='validateCaptcha']")) ||
    /enter the characters you see below/i.test(bodyText);
  if (hasCharacterCaptcha) {
    return { kind: "character_captcha", message: "Amazon yêu cầu CAPTCHA hoặc xác minh robot." };
  }

  const humanLabel = (node: Element): boolean => {
    const parts: string[] = [];
    const el = node as HTMLElement;
    for (const attr of ["aria-label", "aria-description", "title", "name", "value", "id"]) {
      parts.push(el.getAttribute(attr) ?? "");
    }
    const labelledBy = el.getAttribute("aria-labelledby");
    if (labelledBy) {
      for (const id of labelledBy.split(/\s+/)) {
        const ref = id ? doc.getElementById(id) : null;
        if (ref) parts.push(ref.textContent ?? "");
      }
    }
    if (el.id) {
      const escaped = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(el.id) : el.id.replace(/\\/g, "\\\\").replace(/"/g, "\\\"");
      const forLabel = doc.querySelector(`label[for="${escaped}"]`);
      if (forLabel) parts.push(forLabel.textContent ?? "");
    }
    const closestLabel = el.closest("label");
    if (closestLabel) parts.push(closestLabel.textContent ?? "");
    const sibling = el.parentElement ? clean(el.parentElement.textContent ?? "") : "";
    if (sibling.length > 0 && sibling.length <= 180) parts.push(sibling);
    return /i\s*am\s*(a\s+)?human|i['’]m\s*(a\s+)?human/i.test(parts.map(clean).join(" "));
  };

  const findHumanCheckbox = (): HTMLElement | null => {
    for (const node of Array.from(doc.querySelectorAll("input[type='checkbox'], [role='checkbox']"))) {
      if (usable(node) && humanLabel(node)) return node as HTMLElement;
    }
    return null;
  };

  const continueText = (node: HTMLElement): string =>
    clean(
      [
        (node as HTMLInputElement).value,
        node.getAttribute("aria-label"),
        node.getAttribute("title"),
        node.innerText,
        node.textContent
      ].join(" ")
    );

  const findContinueShopping = (): HTMLElement | null => {
    const selectors = "button, a, input[type='submit'], input[type='button'], input[type='image'], [role='button'], .a-button, .a-button-text";
    for (const node of Array.from(doc.querySelectorAll(selectors))) {
      if (!(node instanceof HTMLElement) || !/continue shopping/i.test(continueText(node))) continue;
      const wrapper = node.closest("button, a, [role='button'], .a-button");
      const target = wrapper instanceof HTMLElement ? wrapper : node;
      if (usable(target) || usable(node)) return usable(target) ? target : node;
    }
    return null;
  };

  const checkbox = findHumanCheckbox();
  const continueBtn = findContinueShopping();
  if (checkbox && continueBtn) {
    if (mode !== "click") {
      return { kind: "human_continue", message: "Amazon I am human / Continue shopping interstitial." };
    }
    const alreadyChecked =
      (checkbox instanceof HTMLInputElement && checkbox.checked) || checkbox.getAttribute("aria-checked") === "true";
    if (!alreadyChecked) checkbox.click();
    await sleep(350);
    const again = findContinueShopping() ?? continueBtn;
    again.click();
    return {
      kind: "human_continue",
      message: "Clicked I am human and Continue shopping.",
      clicked: true,
      checked: true,
      continued: true
    };
  }

  if (/sorry, we just need to make sure you're not a robot/i.test(bodyText)) {
    return { kind: "blocked", message: "Amazon yêu cầu CAPTCHA hoặc xác minh robot." };
  }
  return { kind: "none", message: "" };
}
