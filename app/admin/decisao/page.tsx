"use client";

import { AdminGuard } from "@/components/AdminGuard";
import { PainelDecisao } from "@/components/PainelDecisao";

export default function DecisaoPage() {
  return <AdminGuard><PainelDecisao /></AdminGuard>;
}
