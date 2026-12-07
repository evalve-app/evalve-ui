// @vitest-environment happy-dom
import { cleanup, render, screen } from "@testing-library/react";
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

function renderGroup(props: { value?: Rigor; onValueChange?: (id: Rigor) => void; disabled?: boolean } = {}) {
  return render(
    <RadioCardGroup<Rigor>
      legend="Rigor"
      name="rigor"
      options={OPTIONS}
      value={props.value ?? "medium"}
      onValueChange={props.onValueChange ?? (() => {})}
      disabled={props.disabled}
    />,
  );
}

// The parent holds the value, as a page does.
function StatefulGroup({ initial }: { initial: Rigor }) {
  const [value, setValue] = useState<Rigor>(initial);
  return <RadioCardGroup<Rigor> legend="Rigor" name="rigor" options={OPTIONS} value={value} onValueChange={setValue} />;
}

function isChecked(name: string) {
  return (screen.getByRole("radio", { name }) as HTMLInputElement).checked;
}

afterEach(cleanup);

describe("RadioCardGroup", () => {
  it("renders a radiogroup named by its legend, with one radio for each option", () => {
    renderGroup();
    const group = screen.getByRole("radiogroup", { name: "Rigor" });
    expect(group).toBeTruthy();
    expect(screen.getAllByRole("radio").map((radio) => radio.getAttribute("value"))).toEqual(["low", "medium", "high"]);
    expect(screen.getByRole("radio", { name: "Low" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Medium" })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "High" })).toBeTruthy();
  });

  it("describes each radio by its description and its badge", () => {
    renderGroup();
    expect(screen.getByRole("radio", { name: "Low", description: "One run of each Evaluator." })).toBeTruthy();
    expect(screen.getByRole("radio", { name: "Medium", description: "Three runs of each Evaluator. Recommended" })).toBeTruthy();
  });

  it("reports the option whose card is clicked", async () => {
    const onValueChange = vi.fn();
    renderGroup({ onValueChange });
    await userEvent.click(screen.getByText("Five runs of each Evaluator."));
    expect(onValueChange).toHaveBeenCalledWith("high");
  });

  it("moves the choice with the arrow keys", async () => {
    render(<StatefulGroup initial="medium" />);
    screen.getByRole("radio", { name: "Medium" }).focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(isChecked("High")).toBe(true);
    await userEvent.keyboard("{ArrowUp}{ArrowUp}");
    expect(isChecked("Low")).toBe(true);
  });

  it("reports no change while disabled", async () => {
    const onValueChange = vi.fn();
    renderGroup({ onValueChange, disabled: true });
    await userEvent.click(screen.getByText("Five runs of each Evaluator."));
    screen.getByRole("radio", { name: "Medium" }).focus();
    await userEvent.keyboard("{ArrowDown}");
    expect(onValueChange).not.toHaveBeenCalled();
    expect(screen.getAllByRole("radio").every((radio) => (radio as HTMLInputElement).disabled)).toBe(true);
  });
});
