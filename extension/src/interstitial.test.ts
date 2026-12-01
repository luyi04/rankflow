// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { inspectAmazonChallenge } from "./interstitial";
import { scanSerpPage } from "./serp";

const HUMAN_INTERSTITIAL = `
  <div id="challenge">
    <h4>Sorry, we just need to make sure you're not a robot. Please try again.</h4>
    <form action="/errors/validate" method="post">
      <label for="iamhuman">
        <input type="checkbox" id="iamhuman" name="iamhuman" />
        I am human
      </label>
      <button type="submit">Continue shopping</button>
    </form>
  </div>
`;

const CHARACTER_CAPTCHA = `
  <form action="/errors/validateCaptcha" method="get">
    <p>Sorry, we just need to make sure you're not a robot. Please try again.</p>
    <p>Enter the characters you see below</p>
    <img alt="captcha" src="https://example.com/captcha.jpg" />
    <input id="captchacharacters" name="field-keywords" type="text" />
    <label><input type="checkbox" id="iamhuman" /> I am human</label>
    <button type="submit">Continue shopping</button>
  </form>
`;

describe("inspectAmazonChallenge", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
  });

  it("recognizes I am human + Continue shopping and clicks them instead of blocking", async () => {
    document.body.innerHTML = HUMAN_INTERSTITIAL;
    const classified = await inspectAmazonChallenge("classify");
    expect(classified.kind).toBe("human_continue");
    expect(scanSerpPage().kind).toBe("human_continue");

    const clicks: string[] = [];
    const box = document.querySelector<HTMLInputElement>("#iamhuman")!;
    const button = document.querySelector("button")!;
    box.addEventListener("click", () => clicks.push("checkbox"));
    button.addEventListener("click", () => clicks.push("continue"));

    const clicked = await inspectAmazonChallenge("click");
    expect(clicked.kind).toBe("human_continue");
    expect(clicked.clicked).toBe(true);
    expect(clicked.continued).toBe(true);
    expect(box.checked).toBe(true);
    expect(clicks[0]).toBe("checkbox");
    expect(clicks).toContain("continue");
    expect(clicks.indexOf("checkbox")).toBeLessThan(clicks.indexOf("continue"));
  });

  it("still treats a real character CAPTCHA as a hard block, even if Continue shopping is present", async () => {
    document.body.innerHTML = CHARACTER_CAPTCHA;
    const classified = await inspectAmazonChallenge("classify");
    expect(classified.kind).toBe("character_captcha");
    expect(scanSerpPage().kind).toBe("blocked");

    const box = document.querySelector<HTMLInputElement>("#iamhuman")!;
    const button = document.querySelector("button")!;
    let clicked = false;
    box.addEventListener("click", () => {
      clicked = true;
    });
    button.addEventListener("click", () => {
      clicked = true;
    });
    const result = await inspectAmazonChallenge("click");
    expect(result.kind).toBe("character_captcha");
    expect(result.clicked).toBeFalsy();
    expect(clicked).toBe(false);
    expect(box.checked).toBe(false);
  });

  it("blocks the robot sentence when the I am human controls are missing", async () => {
    document.body.innerHTML = `<p>Sorry, we just need to make sure you're not a robot. Please try again.</p>`;
    expect((await inspectAmazonChallenge("classify")).kind).toBe("blocked");
    expect(scanSerpPage().kind).toBe("blocked");
  });

  it("does not treat a normal search page as a challenge", async () => {
    document.body.innerHTML = `<div class="s-main-slot"><div data-component-type="s-search-result" data-asin="B0TEST0001"><span>A table</span></div></div>`;
    expect((await inspectAmazonChallenge("classify")).kind).toBe("none");
    expect(scanSerpPage().kind).toBe("ok");
  });
});
