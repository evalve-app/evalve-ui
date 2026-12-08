// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { TextTooltip } from "./components";

// happy-dom has no layout: the trigger's box and the window size are set by each test.
function placeTrigger(top: number, left = 100) {
  const trigger = screen.getByText("$0.750 of $2.50");
  trigger.getBoundingClientRect = () => ({ top, bottom: top + 20, left, right: left + 80, width: 80, height: 20, x: left, y: top, toJSON: () => ({}) });
  return trigger;
}

function tooltip() {
  return screen.getByRole("tooltip", { hidden: true });
}

beforeEach(() => {
  window.innerWidth = 1000;
  window.innerHeight = 800;
  render(<TextTooltip tooltip="Includes $0.050 for repriced calls">$0.750 of $2.50</TextTooltip>);
});

afterEach(cleanup);

describe("TextTooltip", () => {
  it("describes the text with the tooltip, hidden at first", () => {
    expect(screen.getByText("$0.750 of $2.50").getAttribute("aria-describedby")).toBe(tooltip().id);
    expect(tooltip().hidden).toBe(true);
    expect(tooltip().textContent).toBe("Includes $0.050 for repriced calls");
  });

  it("opens on hover and closes when the pointer leaves", async () => {
    const user = userEvent.setup();
    const trigger = placeTrigger(100);
    await user.hover(trigger);
    expect(tooltip().hidden).toBe(false);
    await user.unhover(trigger);
    expect(tooltip().hidden).toBe(true);
  });

  it("stays open while the text has focus, after the pointer leaves", async () => {
    const user = userEvent.setup();
    const trigger = placeTrigger(100);
    await user.tab();
    expect(document.activeElement).toBe(trigger);
    await user.hover(trigger);
    await user.unhover(trigger);
    expect(tooltip().hidden).toBe(false);
  });

  it("stays open while the pointer is over the text, after focus leaves", async () => {
    const user = userEvent.setup();
    const trigger = placeTrigger(100);
    await user.tab();
    await user.hover(trigger);
    fireEvent.blur(trigger);
    expect(tooltip().hidden).toBe(false);
  });

  it("closes on Escape, and opens again on the next hover", async () => {
    const user = userEvent.setup();
    const trigger = placeTrigger(100);
    await user.tab();
    await user.keyboard("{Escape}");
    expect(tooltip().hidden).toBe(true);
    await user.hover(trigger);
    expect(tooltip().hidden).toBe(false);
  });

  it("closes on Escape while hovered, with the focus elsewhere", async () => {
    const user = userEvent.setup();
    await user.hover(placeTrigger(100));
    expect(document.activeElement).toBe(document.body);
    await user.keyboard("{Escape}");
    expect(tooltip().hidden).toBe(true);
  });

  it("stays open while the pointer moves from the text onto the tooltip", async () => {
    const user = userEvent.setup();
    await user.hover(placeTrigger(100));
    await user.hover(tooltip());
    expect(tooltip().hidden).toBe(false);
  });

  it("closes when the page scrolls, so it never covers another row", async () => {
    const user = userEvent.setup();
    await user.tab();
    expect(tooltip().hidden).toBe(false);
    fireEvent.scroll(document.body);
    expect(tooltip().hidden).toBe(true);
  });

  it("marks the side it opens on, below the text when there is room", async () => {
    const user = userEvent.setup();
    await user.hover(placeTrigger(100));
    expect(tooltip().getAttribute("data-side")).toBe("below");
  });

  it("marks the side it opens on, above the text near the bottom of the window", async () => {
    const user = userEvent.setup();
    await user.hover(placeTrigger(760));
    expect(tooltip().getAttribute("data-side")).toBe("above");
  });

  it("opens below the text when there is room", async () => {
    const user = userEvent.setup();
    await user.hover(placeTrigger(100));
    expect(tooltip().style.top).toBe("124px");
    expect(tooltip().style.bottom).toBe("");
  });

  it("opens above the text near the bottom of the window", async () => {
    const user = userEvent.setup();
    await user.hover(placeTrigger(760));
    expect(tooltip().style.bottom).toBe("44px");
    expect(tooltip().style.top).toBe("");
  });

  it("lines up with the left edge of the text when there is room", async () => {
    const user = userEvent.setup();
    await user.hover(placeTrigger(100));
    expect(tooltip().style.left).toBe("100px");
    expect(tooltip().style.right).toBe("");
  });

  // Whatever the tooltip's width, it overlaps the text, so the pointer can always reach it.
  it("lines up with the right edge of the text near the right edge of the window", async () => {
    const user = userEvent.setup();
    await user.hover(placeTrigger(100, 900));
    expect(tooltip().style.right).toBe("20px");
    expect(tooltip().style.left).toBe("");
  });

  it("stays inside the window when the text is partly outside it", async () => {
    const user = userEvent.setup();
    await user.hover(placeTrigger(100, 960));
    expect(tooltip().style.right).toBe("8px");
  });
});
