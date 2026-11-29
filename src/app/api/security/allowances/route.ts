import { NextRequest, NextResponse } from "next/server";
import { getAllowanceReport } from "@/lib/chain/security";
import { friendlyError } from "@/lib/api/error";

/** ERC-20 授权扫描：/api/security/allowances?address=<addr|ens> */
export async function GET(request: NextRequest) {
  const address = request.nextUrl.searchParams.get("address");
  if (!address) {
    return NextResponse.json({ ok: false, error: "缺少 address 参数" }, { status: 400 });
  }

  try {
    const report = await getAllowanceReport(address);
    return NextResponse.json({ ok: true, data: report });
  } catch (error) {
    return NextResponse.json(
      { ok: false, error: friendlyError("allowances", error) },
      { status: 400 },
    );
  }
}
