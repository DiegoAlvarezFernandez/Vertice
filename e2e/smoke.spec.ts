import { expect, test } from "@playwright/test";

const VIEWPORTS = [
  { name: "1440x900", width: 1440, height: 900 },
  { name: "1366x768", width: 1366, height: 768 },
];

for (const vp of VIEWPORTS) {
  test(`muestra P1–P6 sin scroll vertical inicial en ${vp.name} y sin errores de consola`, async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });
    page.on("pageerror", (err) => {
      pageErrors.push(err.message);
    });

    await page.addInitScript(() => {
      window.sessionStorage.setItem("vertice_splash_seen", "1");
    });
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto("/");

    // Close Director guide modal if shown automatically on first visit
    const closeGuide = page.getByRole("button", { name: /Cerrar guía|Saltar|Entrar/i }).first();
    if (await closeGuide.isVisible({ timeout: 1500 }).catch(() => false)) {
      await closeGuide.click();
    }

    for (let floor = 1; floor <= 6; floor++) {
      const floorEl = page.locator(`[data-floor-id="${floor}"]`).first();
      await expect(floorEl).toBeVisible();
      const box = await floorEl.boundingBox();
      expect(box, `Planta ${floor} sin boundingBox`).not.toBeNull();
      expect(box!.y + box!.height).toBeLessThanOrEqual(vp.height);
    }

    expect(consoleErrors, `console.error detectados: ${consoleErrors.join(" | ")}`).toEqual([]);
    expect(pageErrors, `pageerror detectados: ${pageErrors.join(" | ")}`).toEqual([]);
  });
}

test("navega por recorrido demo, Agentes, Archivos e Historial vacío sin errores", async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });

  await page.addInitScript(() => {
    window.sessionStorage.setItem("vertice_splash_seen", "1");
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");

  const closeGuide = page.getByRole("button", { name: /Cerrar guía|Saltar|Entrar/i }).first();
  if (await closeGuide.isVisible({ timeout: 1500 }).catch(() => false)) {
    await closeGuide.click();
  }

  // Trigger demo walkthrough
  const demoBtn = page.getByRole("button", { name: "Probar recorrido" }).first();
  await expect(demoBtn).toBeVisible();
  await demoBtn.click();

  // Navigate top-level views
  await page.getByRole("button", { name: "Agentes" }).first().click();
  await expect(page.getByText(/Agente 1/i).first()).toBeVisible();

  await page.getByRole("button", { name: "Archivos" }).first().click();
  await page.waitForTimeout(200);

  await page.getByRole("button", { name: "Historial" }).first().click();
  await expect(page.getByRole("heading", { name: "Historial de proyectos" })).toBeVisible();

  // On empty history, the search input must stay hidden
  const hasJobs = await page.locator("tbody tr").count();
  if (hasJobs === 0) {
    await expect(page.getByPlaceholder("Buscar por objetivo o ID...")).toHaveCount(0);
  }

  expect(consoleErrors, `console.error detectados: ${consoleErrors.join(" | ")}`).toEqual([]);
  expect(pageErrors, `pageerror detectados: ${pageErrors.join(" | ")}`).toEqual([]);
});
