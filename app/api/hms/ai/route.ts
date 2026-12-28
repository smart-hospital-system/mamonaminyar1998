import { body, json, route } from "@/lib/api";
import { canAccessHmsAiAction, requireHmsApi, type HmsAiAction } from "@/lib/hms/auth";
import { hmsReady } from "@/lib/hms/db";
import {
  departmentLoad, draftNote, forecastOpd, generateFollowUps, insights, noShowRisk,
  parseLabResult, screenPrescription, suggestTemplate, triage,
  type RxLine, type Vitals,
} from "@/lib/hms/ai";
import { getSettings } from "@/lib/hms/db";

export const POST = route(async (req) => {
  const user = await requireHmsApi();
  hmsReady();
  const p = await body<{
    action?: string;
    lines?: RxLine[];
    allergies?: string | null;
    vitals?: Vitals;
    diagnosis?: string;
    text?: string;
    days?: number;
    patientIds?: string[];
  }>(req);

  switch (p.action) {
    case "screen":
      if (!canAccessHmsAiAction(user.role, "screen" as HmsAiAction)) {
        return json({ error: "Your role cannot use this clinical assistant action." }, 403);
      }
      return json({ result: screenPrescription(p.lines ?? [], p.allergies) });
    case "triage":
      if (!canAccessHmsAiAction(user.role, "triage" as HmsAiAction)) {
        return json({ error: "Your role cannot use this clinical assistant action." }, 403);
      }
      return json({ result: triage(p.vitals ?? {}) });
    case "doses":
      if (!canAccessHmsAiAction(user.role, "doses" as HmsAiAction)) {
        return json({ error: "Your role cannot use this clinical assistant action." }, 403);
      }
      return json({
        error: "Dose suggestions are disabled until verified measured observations are recorded against the patient encounter.",
        disabled: true,
      }, 409);
    case "note":
      if (!canAccessHmsAiAction(user.role, "note" as HmsAiAction)) {
        return json({ error: "Your role cannot use this clinical assistant action." }, 403);
      }
      return json({ result: draftNote(p.diagnosis ?? "", p.vitals) });
    case "template":
      if (!canAccessHmsAiAction(user.role, "template" as HmsAiAction)) {
        return json({ error: "Your role cannot use this clinical assistant action." }, 403);
      } {
      const suggested = suggestTemplate(p.diagnosis ?? "");
      const active = Number(getSettings().theme?.rx_template ?? 1);
      return json({ suggested, active, reason: `“${p.diagnosis ?? "General"}” prints best on template ${suggested}.` });
    }
    case "lab":
      if (!canAccessHmsAiAction(user.role, "lab" as HmsAiAction)) {
        return json({ error: "Your role cannot use this clinical assistant action." }, 403);
      }
      return json({ result: parseLabResult(p.text ?? "") });
    case "insights":
      if (!canAccessHmsAiAction(user.role, "insights" as HmsAiAction)) {
        return json({ error: "Your role cannot use this clinical assistant action." }, 403);
      }
      return json({ result: insights() });
    case "forecast":
      if (!canAccessHmsAiAction(user.role, "forecast" as HmsAiAction)) {
        return json({ error: "Your role cannot use this clinical assistant action." }, 403);
      }
      return json({ result: forecastOpd(Number(p.days ?? 14)) });
    case "followups":
      if (!canAccessHmsAiAction(user.role, "followups" as HmsAiAction)) {
        return json({ error: "Your role cannot use this clinical assistant action." }, 403);
      }
      return json({ result: generateFollowUps(p.patientIds) });
    case "noshow":
      if (!canAccessHmsAiAction(user.role, "noshow" as HmsAiAction)) {
        return json({ error: "Your role cannot use this clinical assistant action." }, 403);
      }
      return json({ result: noShowRisk(8) });
    case "load":
      if (!canAccessHmsAiAction(user.role, "load" as HmsAiAction)) {
        return json({ error: "Your role cannot use this clinical assistant action." }, 403);
      }
      return json({ result: departmentLoad() });
    default:
      return json({ error: "Unknown AI action" }, 422);
  }
});

export const dynamic = "force-dynamic";
