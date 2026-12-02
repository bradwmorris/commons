import { chromium, expect } from "@playwright/test";
import fs from "node:fs";

const { origin, password } = JSON.parse(fs.readFileSync(process.env.COMMONS_ATOMIC_FIXTURE, "utf8"));
const browser = await chromium.launch({ executablePath: process.env.COMMONS_CHROMIUM_BINARY });
const page = await browser.newPage({ timezoneId: "Australia/Sydney", viewport: { width: 1280, height: 800 } });
const headers = { Origin: origin };

try {
  await page.goto(origin + "/tasks");
  await page.getByLabel("Username", { exact: true }).fill("alice");
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("navigation")).toBeVisible();
  const me = await (await page.request.get(origin + "/api/me")).json();
  const contract = await (await page.request.get(origin + "/api/contract")).json();
  const { latest_due_date: cutoff, timezone } = contract.task_scheduling;
  expect(timezone).toBe("Australia/Sydney");
  expect(contract.task_required).not.toContain("due_at");
  const lastDay = new Date(cutoff + "T12:00:00Z");
  lastDay.setUTCDate(lastDay.getUTCDate() + 1);
  const late = lastDay.toISOString().slice(0, 10);
  const offsetAt = day => {
    const date = new Date(day + "T01:00:00Z");
    const zone = new Intl.DateTimeFormat("en", { timeZone: timezone, timeZoneName: "longOffset" }).formatToParts(date);
    return zone.find(part => part.type === "timeZoneName").value.slice(3);
  };
  const apply = operations => page.request.post(origin + "/api/apply", {
    headers, data: { contract_version: "commons/0.1", idempotency_key: crypto.randomUUID(), operations },
  });
  const create = (title, fields) => ({
    op: "create_object", local_ref: "new", kind: "task", title, description: "Synthetic scheduled task.",
    fields: { owner_object_id: me.id, status: "todo", work_kind: "general", priority: "low", ...fields },
  });
  expect((await apply([create("Too late", { due_at: late + "T00:00:00" + offsetAt(late) })])).status()).toBe(422);
  expect((await apply([create("Missing date", {})])).status()).toBe(422);
  const boundary = cutoff + "T23:59:00" + offsetAt(cutoff);
  expect((await apply([create("Task horizon boundary", { due_at: boundary })])).status()).toBe(200);
  expect((await apply([create("Dated backlog", { status: "backlog", due_at: boundary })])).status()).toBe(422);
  expect((await apply([create("Task horizon low", { status: "backlog" })])).status()).toBe(200);

  await page.getByRole("button", { name: "New task", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title", { exact: true }).fill("Task horizon high");
  await dialog.getByLabel("Description", { exact: true }).fill("Synthetic undated high priority task.");
  await dialog.getByLabel("Due date & time", { exact: false }).fill(late + "T12:00");
  await dialog.getByRole("button", { name: "Create task" }).click();
  await expect(dialog.getByRole("alert")).toContainText("or use Backlog");
  await dialog.getByLabel("Priority", { exact: true }).selectOption("high");
  await dialog.getByLabel("Scheduling").selectOption("backlog");
  await expect(dialog.getByLabel("Due date & time", { exact: false })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Create task" }).click();
  await expect(page.getByRole("button", { name: "Schedule task" })).toBeVisible();
  const taskUrl = page.url();
  const id = taskUrl.split("/").at(-1);
  const read = async () => (await (await page.request.get(origin + "/api/objects/" + id)).json()).object.fields;
  expect(await read()).toMatchObject({ status: "backlog", priority: "high" });
  expect((await read()).due_at).toBeUndefined();
  await page.goto(origin + "/tasks");
  const findBacklog = () => page.locator("details.task-backlog");
  await expect(findBacklog().locator("summary")).toBeVisible();
  await expect(findBacklog()).not.toHaveAttribute("open", "");
  await expect(page.getByRole("link", { name: "Open Task horizon high" })).toBeHidden();
  await findBacklog().locator("summary").press("Enter");
  await expect(findBacklog().getByText(/Task horizon (high|low)/)).toHaveText(["Task horizon high", "Task horizon low"]);
  await page.getByRole("button", { name: "Board", exact: true }).click();
  await expect(findBacklog().locator("summary")).toBeVisible();
  await expect(findBacklog()).not.toHaveAttribute("open", "");
  await findBacklog().locator("summary").click();
  await expect(findBacklog().getByRole("link", { name: "Open Task horizon high" })).toBeVisible();
  await page.screenshot({ path: process.env.COMMONS_ATOMIC_RESULTS + "/task-backlog.png" });

  await page.goto(taskUrl);
  const input = page.getByLabel("Due date & time", { exact: false });
  await input.fill(cutoff + "T23:59");
  await page.getByRole("button", { name: "Schedule task" }).click();
  await expect(page.getByRole("button", { name: "Move to Backlog" })).toBeVisible();
  expect(await read()).toMatchObject({ status: "todo" });
  await page.getByRole("button", { name: "Move to Backlog" }).click();
  await expect(page.getByRole("button", { name: "Schedule task" })).toBeVisible();
  expect((await read()).due_at).toBeUndefined();
  console.log("Scheduling horizon API and backlog browser flow passed");
} finally {
  await browser.close();
}
