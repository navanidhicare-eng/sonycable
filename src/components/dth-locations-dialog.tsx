"use client";

import { useState, useEffect, useMemo } from "react";
import { db } from "@/lib/firebase";
import {
  collection,
  addDoc,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  where,
  serverTimestamp,
  getDocs,
  writeBatch,
} from "firebase/firestore";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { AP_LOCATIONS, getMergedLocations, CustomLocation } from "@/lib/apLocations";
import { MapPin, Plus, Trash2, Loader2, RefreshCw } from "lucide-react";

interface DthLocationDoc extends CustomLocation {
  id: string;
  adminId?: string;
}

interface DthLocationsDialogProps {
  userId: string;
}

export function DthLocationsDialog({ userId }: DthLocationsDialogProps) {
  const [open, setOpen] = useState(false);
  const [customLocations, setCustomLocations] = useState<DthLocationDoc[]>([]);
  const [districtInput, setDistrictInput] = useState("Anakapalli");
  const [isCustomDistrict, setIsCustomDistrict] = useState(false);
  const [mandalInput, setMandalInput] = useState("V.Madugula");
  const [isCustomMandal, setIsCustomMandal] = useState(false);
  const [villageInput, setVillageInput] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isSyncing, setIsSyncing] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    if (!open) return;
    const unsub = onSnapshot(collection(db, "dth_locations"), (snap) => {
      const list = snap.docs.map((d) => ({
        id: d.id,
        district: d.data().district || "",
        mandal: d.data().mandal || "",
        village: d.data().village || "",
        adminId: d.data().adminId || "",
      }));
      setCustomLocations(list);
    });
    return () => unsub();
  }, [open]);

  const mergedLocations = useMemo(
    () => getMergedLocations(customLocations),
    [customLocations]
  );

  const availableDistricts = useMemo(
    () => mergedLocations.map((d) => d.district),
    [mergedLocations]
  );

  const availableMandals = useMemo(() => {
    if (isCustomDistrict || !districtInput.trim()) return [];
    const found = mergedLocations.find(
      (d) => d.district.toLowerCase() === districtInput.trim().toLowerCase()
    );
    return found ? found.mandals.map((m) => m.mandal) : [];
  }, [mergedLocations, districtInput, isCustomDistrict]);

  const handleAddLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    const dist = districtInput.trim();
    const mand = mandalInput.trim();
    const vill = villageInput.trim();

    if (!dist || !mand || !vill) {
      toast({
        variant: "destructive",
        title: "Missing fields",
        description: "Please enter District, Mandal, and Village name.",
      });
      return;
    }

    // Prevent duplicates
    const existingDist = mergedLocations.find(
      (d) => d.district.toLowerCase() === dist.toLowerCase()
    );
    const existingMandal = existingDist?.mandals.find(
      (m) => m.mandal.toLowerCase() === mand.toLowerCase()
    );
    const duplicateVillage = existingMandal?.villages.some(
      (v) => v.toLowerCase() === vill.toLowerCase()
    );

    if (duplicateVillage) {
      toast({
        variant: "destructive",
        title: "Already exists",
        description: `"${vill}" already exists under ${mand}, ${dist}.`,
      });
      return;
    }

    setIsSaving(true);
    try {
      await addDoc(collection(db, "dth_locations"), {
        district: dist,
        mandal: mand,
        village: vill,
        adminId: userId,
        createdAt: serverTimestamp(),
      });
      setVillageInput("");
      toast({
        title: "DTH Location Added",
        description: `"${vill}" (${mand}, ${dist}) is now live in Admin & Operator App!`,
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Failed to add",
        description: err?.message || "Could not save location.",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteLocation = async (locId: string, villageName: string) => {
    try {
      await deleteDoc(doc(db, "dth_locations", locId));
      toast({
        title: "Deleted",
        description: `Removed "${villageName}" from custom DTH locations.`,
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Error",
        description: err?.message || "Could not delete.",
      });
    }
  };

  const handleSyncFromCustomers = async () => {
    setIsSyncing(true);
    try {
      const custSnap = await getDocs(
        query(collection(db, "customers"), where("userId", "==", userId))
      );
      const batch = writeBatch(db);
      let addedCount = 0;

      const currentMerged = getMergedLocations(customLocations);

      custSnap.docs.forEach((d) => {
        const data = d.data();
        const dist = (data.district || "").trim();
        const mand = (data.mandal || "").trim();
        const vill = (data.village || "").trim();
        if (!dist || !mand || !vill) return;

        const dObj = currentMerged.find(
          (x) => x.district.toLowerCase() === dist.toLowerCase()
        );
        const mObj = dObj?.mandals.find(
          (x) => x.mandal.toLowerCase() === mand.toLowerCase()
        );
        const exists = mObj?.villages.some(
          (x) => x.toLowerCase() === vill.toLowerCase()
        );

        if (!exists) {
          const ref = doc(collection(db, "dth_locations"));
          batch.set(ref, {
            district: dist,
            mandal: mand,
            village: vill,
            adminId: userId,
            createdAt: serverTimestamp(),
          });
          addedCount++;
          // Update local tracking so we don't add duplicates within the same batch
          if (!dObj) {
            currentMerged.push({
              district: dist,
              mandals: [{ mandal: mand, villages: [vill] }],
            });
          } else if (!mObj) {
            dObj.mandals.push({ mandal: mand, villages: [vill] });
          } else {
            mObj.villages.push(vill);
          }
        }
      });

      if (addedCount > 0) {
        await batch.commit();
        toast({
          title: "Sync Complete",
          description: `${addedCount} new DTH location(s) synced from existing customers.`,
        });
      } else {
        toast({
          title: "All Synced",
          description: "All customer DTH locations are already in the list.",
        });
      }
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Sync Failed",
        description: err?.message || "Could not sync.",
      });
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className="h-8 text-xs border-purple-200 text-purple-700 hover:bg-purple-50"
        >
          <MapPin className="mr-1.5 h-3.5 w-3.5 text-purple-600" />
          DTH Locations
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MapPin className="h-5 w-5 text-orange-600" />
            Manage DTH Locations (District / Mandal / Village)
          </DialogTitle>
          <DialogDescription>
            Locations added here are synced live to both the Admin Dashboard and the Operator Mobile App.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleAddLocation} className="space-y-3 pt-2 border-b pb-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {/* District */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">District</label>
                <button
                  type="button"
                  onClick={() => {
                    setIsCustomDistrict(!isCustomDistrict);
                    if (!isCustomDistrict) {
                      setDistrictInput("");
                      setIsCustomMandal(true);
                      setMandalInput("");
                    } else {
                      setDistrictInput(availableDistricts[0] || "Anakapalli");
                      setIsCustomMandal(false);
                    }
                  }}
                  className="text-[11px] font-semibold text-orange-600 hover:underline"
                >
                  {isCustomDistrict ? "Select Existing" : "+ New District"}
                </button>
              </div>
              {isCustomDistrict ? (
                <Input
                  placeholder="Enter new District..."
                  value={districtInput}
                  onChange={(e) => setDistrictInput(e.target.value)}
                  className="h-9 text-sm"
                />
              ) : (
                <Select
                  value={districtInput}
                  onValueChange={(val) => {
                    setDistrictInput(val);
                    const found = mergedLocations.find((d) => d.district === val);
                    setMandalInput(found?.mandals[0]?.mandal || "");
                    setIsCustomMandal(false);
                  }}
                >
                  <SelectTrigger className="h-9 text-sm">
                    <SelectValue placeholder="Select District" />
                  </SelectTrigger>
                  <SelectContent>
                    {availableDistricts.map((d) => (
                      <SelectItem key={d} value={d}>
                        {d}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            {/* Mandal */}
            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-700">Mandal</label>
                {!isCustomDistrict && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsCustomMandal(!isCustomMandal);
                      setMandalInput(!isCustomMandal ? "" : availableMandals[0] || "");
                    }}
                    className="text-[11px] font-semibold text-orange-600 hover:underline"
                  >
                    {isCustomMandal ? "Select Existing" : "+ New Mandal"}
                  </button>
                )}
              </div>
              {isCustomMandal || isCustomDistrict ? (
                <Input
                  placeholder="Enter new Mandal..."
                  value={mandalInput}
                  onChange={(e) => setMandalInput(e.target.value)}
                  className="h-9 text-sm"
                />
              ) : (
                <Select value={mandalInput} onValueChange={setMandalInput}>
                  <SelectTrigger className="h-9 text-sm">
                    <SelectValue placeholder="Select Mandal" />
                  </SelectTrigger>
                  <SelectContent>
                    {availableMandals.map((m) => (
                      <SelectItem key={m} value={m}>
                        {m}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
          </div>

          {/* Village */}
          <div className="space-y-1">
            <label className="text-xs font-semibold text-slate-700">Village / Area Name</label>
            <div className="flex gap-2">
              <Input
                placeholder="Enter Village / Area name..."
                value={villageInput}
                onChange={(e) => setVillageInput(e.target.value)}
                className="h-9 text-sm"
              />
              <Button
                type="submit"
                disabled={isSaving}
                className="h-9 bg-orange-600 hover:bg-orange-700 text-white px-4"
              >
                {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4 mr-1" />}
                Add
              </Button>
            </div>
          </div>
        </form>

        {/* Sync & Custom Locations List */}
        <div className="space-y-3 pt-1">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Custom Added Locations ({customLocations.length})
            </h4>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleSyncFromCustomers}
              disabled={isSyncing}
              className="h-7 text-xs text-orange-600 hover:text-orange-700"
            >
              {isSyncing ? (
                <Loader2 className="mr-1 h-3 w-3 animate-spin" />
              ) : (
                <RefreshCw className="mr-1 h-3 w-3" />
              )}
              Sync from DTH Customers
            </Button>
          </div>

          {customLocations.length === 0 ? (
            <p className="text-xs text-slate-400 text-center py-4 bg-slate-50 rounded-lg border border-dashed">
              No custom DTH locations added yet. Default AP locations ({AP_LOCATIONS.length} districts) are active.
            </p>
          ) : (
            <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
              {customLocations.map((loc) => (
                <div
                  key={loc.id}
                  className="flex items-center justify-between px-3 py-2 bg-slate-50 rounded-lg border text-xs"
                >
                  <div>
                    <span className="font-bold text-slate-800">{loc.village}</span>
                    <span className="text-slate-500 ml-1.5">
                      • {loc.mandal}, {loc.district}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleDeleteLocation(loc.id, loc.village || "")}
                    className="text-red-500 hover:text-red-700 p-1"
                    title="Delete location"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
