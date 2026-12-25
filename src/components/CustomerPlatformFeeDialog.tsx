"use client";

import React, { useEffect, useMemo, useState } from "react";
import { Percent, IndianRupee, Loader2, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/hooks/use-toast";
import { auth } from "@/lib/firebase";

export function CustomerPlatformFeeDialog() {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feeType, setFeeType] = useState<"PERCENTAGE" | "FLAT">("PERCENTAGE");
  const [feeValueStr, setFeeValueStr] = useState("0");

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const token = await auth.currentUser?.getIdToken();
        if (!token) return;
        const res = await fetch("/api/operator/platform-fee", {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json();
        if (!cancelled && res.ok) {
          setFeeType(data.feeType === "FLAT" ? "FLAT" : "PERCENTAGE");
          setFeeValueStr(String(data.feeValue ?? 0));
        }
      } catch {
        // non-blocking
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  const preview = useMemo(() => {
    const val = Math.max(0, Number(feeValueStr) || 0);
    const sampleBase = 300;
    const fee =
      val <= 0
        ? 0
        : feeType === "PERCENTAGE"
          ? Math.round(sampleBase * val) / 100
          : Math.round(val * 100) / 100;
    const total = Math.round((sampleBase + fee) * 100) / 100;
    return { fee, total };
  }, [feeType, feeValueStr]);

  const handleSave = async () => {
    const num = Number(feeValueStr);
    if (!Number.isFinite(num) || num < 0) {
      toast({
        variant: "destructive",
        title: "Invalid Fee",
        description: "Enter 0 or a positive number.",
      });
      return;
    }
    if (feeType === "PERCENTAGE" && num > 10) {
      toast({
        variant: "destructive",
        title: "Max Limit Exceeded",
        description: "Percentage fee cannot exceed 10%.",
      });
      return;
    }
    if (feeType === "FLAT" && num > 25) {
      toast({
        variant: "destructive",
        title: "Max Limit Exceeded",
        description: "Flat fee cannot exceed ₹25.",
      });
      return;
    }

    setSaving(true);
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error("Not authenticated");
      const res = await fetch("/api/operator/platform-fee", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ feeType, feeValue: num }),
      });
      const data = await res.json();
      if (!res.ok || !data?.success) {
        throw new Error(data?.error || "Failed to save platform fee.");
      }
      toast({
        title: "Customer Platform Fee Saved",
        description:
          num === 0
            ? "Customer Platform Fee set to ₹0 (no extra charge on checkout)."
            : feeType === "PERCENTAGE"
              ? `Customers will see a ${data.feeValue}% Platform Fee on online checkout.`
              : `Customers will see a ₹${data.feeValue} Platform Fee on online checkout.`,
      });
      setOpen(false);
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Save Failed",
        description: err?.message || "Could not update fee.",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-8 text-xs border-emerald-200 text-emerald-700 hover:bg-emerald-50 font-medium"
        >
          <Percent className="mr-1.5 h-3.5 w-3.5 text-emerald-600" />
          Customer Fee
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Customer Online Platform Fee</DialogTitle>
          <DialogDescription>
            Optional fee added on customer online checkout (shown as &ldquo;Platform Fee&rdquo;). Set 0 to charge customers nothing extra.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="py-8 flex items-center justify-center text-sm text-muted-foreground gap-2">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading current setting...
          </div>
        ) : (
          <div className="space-y-4 py-2">
            <div className="grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant={feeType === "PERCENTAGE" ? "default" : "outline"}
                onClick={() => setFeeType("PERCENTAGE")}
                className="h-9 text-xs font-semibold"
              >
                <Percent className="mr-1.5 h-3.5 w-3.5" /> Percentage (%)
              </Button>
              <Button
                type="button"
                variant={feeType === "FLAT" ? "default" : "outline"}
                onClick={() => setFeeType("FLAT")}
                className="h-9 text-xs font-semibold"
              >
                <IndianRupee className="mr-1.5 h-3.5 w-3.5" /> Flat Amount (₹)
              </Button>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="customer-platform-fee-input">
                {feeType === "PERCENTAGE"
                  ? "Platform Fee % (0 to 10%)"
                  : "Platform Fee ₹ (0 to ₹25)"}
              </Label>
              <Input
                id="customer-platform-fee-input"
                type="number"
                step="0.01"
                min={0}
                max={feeType === "PERCENTAGE" ? 10 : 25}
                value={feeValueStr}
                onChange={(e) => setFeeValueStr(e.target.value)}
                placeholder={feeType === "PERCENTAGE" ? "e.g. 2" : "e.g. 4"}
              />
            </div>

            <div className="rounded-lg border bg-slate-50 p-3 text-xs space-y-1">
              <div className="font-semibold text-slate-700">Customer Checkout Preview (₹300 Bill):</div>
              <div className="text-slate-600">
                Bill ₹300 {preview.fee > 0 ? `+ Platform Fee ₹${preview.fee}` : ""} ={" "}
                <strong className="text-slate-900">Customer Pays ₹{preview.total}</strong>
              </div>
              <div className="text-[11px] text-slate-500">
                Customer ledger always credits ₹300 toward their cable bill/pack.
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button type="button" onClick={handleSave} disabled={saving}>
                {saving ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Save className="mr-1.5 h-3.5 w-3.5" />
                )}
                Save Setting
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
