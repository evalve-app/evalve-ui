// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { RadioCardGroup } from "./components";

type Rigor = "low" | "medium" | "high";

const OPTIONS = [
  { id: "low" as const, label: "Low", description: "One run of each Evaluator." },
  { id: "medium" as const, label: "Medium", description: "Three runs of each Evaluator.", badge: "Recommended" },
  { id: "high" as const, label: "High", description: "Five runs of each Evaluator." },
];

const GROUP = { legend: "Rigor", name: "rigor", options: OPTIONS };

function renderGroup(props: { value?: Rigor; onValueChange?: (id: Rigor) => void; disabled?: boolean } = {}) {
  return render(<RadioCardGroup<Rigor> {...GROUP} value={props.value ?? "medium"} onValueChange={props.onValueChange ?? (() => {})} disabled={props.disabled} />);
}

// The parent holds the value, as a page does.
function StatefulGroup({ initial, onValueChange }: { initial: Rigor; onValueChange: (id: Rigor) => void }) {
  const [value, setValue] = useState<Rigor>(initial);
  return <RadioCardGroup<Rigor> {...GROUP} value={value} onValueChange={(id) => { onValueChange(id); setValue(id); }} />;
}

function radio(name: string) {
  return screen.getByRole("radio", { name }) as HTMLInputElement;
}

afterEach(cleanup);

describe("RadioCardGroup", () => {
  it("renders a radiogroup named by its legend, with one radio named by each label", () => {
    renderGroup();
    const group = screen.getByRole("radiogroup", { name: "Rigor" });
    expect(within(group).getAllByRole("radio").map((r) => r.getAttribute("value"))).toEqual(["low", "medium", "high"]);
    expect(["Low", "Medium", "High"].map((name) => radio(name).value)).toEqual(["low", "medium", "high"]);
    expect(radio("Medium").checked).toBe(true);
  });

  it("renders the badge of an option", () => {
    renderGroup();
    expect(screen.getAllByText("Recommended")).toHaveLength(1);
  });

  it("describes each radio by its description and its badge", () => {
    renderGroup();
    // getByRole throws when no radio has this name and description.
    screen.getByRole("radio", { name: "Low", description: "One run of each Evaluator." });
    screen.getByRole("radio", { name: "Medium", description: "Three runs of each Evaluator. Recommended" });
  });

  it("reports the option whose card is clicked", async () => {
    const onValueChange = vi.fn();
    renderGroup({ onValueChange });
    await userEvent.click(screen.getByText("Five runs of each Evaluator."));
    expect(onValueChange).toHaveBeenCalledWith("high");
  });

  it("moves the choice with the arrow keys", async () => {
    const onValueChange = vi.fn();
    render(<StatefulGroup initial="medium" onValueChange={onValueChange} />);
    radio("Medium").focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(onValueChange).toHaveBeenLastCalledWith("high");
    expect(radio("High").checked).toBe(true);
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(onValueChange.mock.calls.map(([id]) => id)).toEqual(["high", "medium", "low"]);
    expect(radio("Low").checked).toBe(true);
  });

  it("reports no change while disabled", async () => {
    const onValueChange = vi.fn();
    renderGroup({ onValueChange, disabled: true });
    await userEvent.click(screen.getByText("Five runs of each Evaluator."));
    radio("Medium").focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(onValueChange).not.toHaveBeenCalled();
    expect(["Low", "Medium", "High"].every((name) => radio(name).disabled)).toBe(true);
  });
});
