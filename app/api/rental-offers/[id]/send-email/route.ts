import { NextResponse } from "next/server";

import * as nodemailer from "nodemailer";

import { createSupabaseClient } from "@/lib/supabase/client";
import { rentalErrorMessage } from "@/lib/rental/server";

function getEnv(name: string): string {
  const v = process.env[name];
  if (!v || !v.trim()) throw new Error(`Missing env: ${name}`);
  return v.trim();
}

function getString(row: unknown, key: string): string | null {
  if (!row || typeof row !== "object") return null;
  const value = (row as Record<string, unknown>)[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function firstEmailFromCustomer(customer: unknown): string | null {
  const keys = ["email", "e_mail", "mail", "email_address", "contact_email", "customer_email"];
  for (const k of keys) {
    const v = getString(customer, k);
    if (v) return v;
  }
  return null;
}

type SendRentalOfferEmailBody = {
  to?: string;
  pdfBase64?: string; // data:application/pdf;base64,.... OR raw base64
  fileName?: string;
};

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const startedAt = Date.now();

  try {
    const { id } = await params;
    const body = (await req.json().catch(() => null)) as SendRentalOfferEmailBody | null;
    if (!body) {
      return NextResponse.json(
        { ok: false, error: "Invalid JSON", latencyMs: Date.now() - startedAt },
        { status: 400 },
      );
    }

    const supabase = createSupabaseClient();

    const offerRes = await supabase.from("rental_offers").select("*").eq("id", id).maybeSingle();
    if (offerRes.error) {
      const msg = offerRes.error.message;
      return NextResponse.json(
        {
          ok: false,
          error: rentalErrorMessage(msg),
          latencyMs: Date.now() - startedAt,
        },
        { status: 500 },
      );
    }
    if (!offerRes.data) {
      return NextResponse.json(
        { ok: false, error: "Teklif bulunamadı", latencyMs: Date.now() - startedAt },
        { status: 404 },
      );
    }

    const customerId = getString(offerRes.data, "customer_id");
    const offerNo = getString(offerRes.data, "offer_no") || id;

    const customerRes = customerId
      ? await supabase.from("customers").select("*").eq("id", customerId).maybeSingle()
      : ({ data: null, error: null } as {
          data: unknown | null;
          error: { message: string } | null;
        });

    if (customerRes.error) {
      return NextResponse.json(
        { ok: false, error: customerRes.error.message, latencyMs: Date.now() - startedAt },
        { status: 500 },
      );
    }

    const customer = customerRes.data;
    const customerDisplay =
      getString(customer, "company_name") ||
      getString(customer, "customer_name") ||
      [getString(customer, "first_name"), getString(customer, "last_name")]
        .filter(Boolean)
        .join(" ") ||
      customerId ||
      "Müşteri";

    const to = (body.to && body.to.trim()) || firstEmailFromCustomer(customer);
    if (!to) {
      return NextResponse.json(
        {
          ok: false,
          error: "Müşteri e-posta adresi bulunamadı (to).",
          latencyMs: Date.now() - startedAt,
        },
        { status: 400 },
      );
    }

    const gmailUser = getEnv("NEXA_GMAIL_USER");
    const gmailAppPass = getEnv("NEXA_GMAIL_APP_PASS");

    const subject = `${customerDisplay} ${offerNo} nolu kiralama teklifi hk`;

    const text =
      `Merhabalar ${customerDisplay},\n\n` +
      `Görüşmemize istinaden (${offerNo}) nolu kiralama teklifimizi ekte bilginize sunarım.\n\n` +
      `Berk YARDIMOĞLU\n\n` +
      `NEXA\n\n` +
      `0506 280 25 35\n`;

    const html =
      `<p>Merhabalar ${customerDisplay},</p>` +
      `<p>Görüşmemize istinaden (<b>${offerNo}</b>) nolu kiralama teklifimizi ekte bilginize sunarım.</p>` +
      `<p><b>Berk YARDIMOĞLU</b></p>` +
      `<p>NEXA<br/>0506 280 25 35</p>`;

    const transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user: gmailUser, pass: gmailAppPass },
    });

    const attachments: Array<{
      filename: string;
      content: string;
      encoding: "base64";
      contentType: string;
    }> = [];

    if (body.pdfBase64) {
      const raw = body.pdfBase64.includes(",") ? body.pdfBase64.split(",")[1] : body.pdfBase64;
      const safeName = (body.fileName && body.fileName.trim()) || `kiralama_teklifi_${offerNo}.pdf`;
      attachments.push({
        filename: safeName.endsWith(".pdf") ? safeName : `${safeName}.pdf`,
        content: raw,
        encoding: "base64",
        contentType: "application/pdf",
      });
    }

    const info = await transporter.sendMail({
      from: gmailUser,
      to,
      subject,
      text,
      html,
      attachments,
    });

    return NextResponse.json({
      ok: true,
      messageId: info.messageId,
      to,
      subject,
      latencyMs: Date.now() - startedAt,
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: error instanceof Error ? error.message : "Unknown error",
        latencyMs: Date.now() - startedAt,
      },
      { status: 500 },
    );
  }
}
