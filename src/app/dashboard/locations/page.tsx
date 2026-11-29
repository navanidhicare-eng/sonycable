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
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AP_LOCATIONS, getMergedLocations, CustomLocation } from "@/lib/apLocations";
import {
  MapPin,
  Plus,
  Trash2,
  Loader2,
  RefreshCw,
  Search,
  Tv,
  SatelliteDish,
  CheckCircle2,
} from "lucide-react";

interface DthLocationDoc extends CustomLocation {
  id: string;
  adminId?: string;
}

interface CableAreaDoc {
  id: string;
  name: string;
  userId?: string;
}

export default function LocationsPage() {
  const { user, loading: authLoading } = useAuth();
  const { toast } = useToast();

  // DTH Locations state
  const [customLocations, setCustomLocations] = useState<DthLocationDoc[]>([]);
  const [districtInput, setDistrictInput] = useState("Anakapalli");
  const [isCustomDistrict, setIsCustomDistrict] = useState(false);
  const [mandalInput, setMandalInput] = useState("V.Madugula");
  const [isCustomMandal, setIsCustomMandal] = useState(false);
  const [villageInput, setVillageInput] = useState("");
  const [dthSearch, setDthSearch] = useState("");
  const [isSavingDth, setIsSavingDth] = useState(false);
  const [isSyncingDth, setIsSyncingDth] = useState(false);

  // Cable Areas state
  const [cableAreas, setCableAreas] = useState<CableAreaDoc[]>([]);
  const [newAreaName, setNewAreaName] = useState("");
  const [areaSearch, setAreaSearch] = useState("");
  const [isSavingArea, setIsSavingArea] = useState(false);
  const [isSyncingAreas, setIsSyncingAreas] = useState(false);

  useEffect(() => {
    if (authLoading || !user) return;

    const unsubDth = onSnapshot(collection(db, "dth_locations"), (snap) => {
      const list = snap.docs.map((d) => ({
        id: d.id,
        district: d.data().district || "",
        mandal: d.data().mandal || "",
        village: d.data().village || "",
        adminId: d.data().adminId || "",
      }));
      setCustomLocations(list);
    });

    const unsubAreas = onSnapshot(
      query(collection(db, "areas"), where("userId", "==", user.uid)),
      (snap) => {
        const list = snap.docs
          .map((d) => ({
            id: d.id,
            name: (d.data().name || "").toString().trim(),
            userId: d.data().userId || "",
          }))
          .filter((a) => a.name.length > 0)
          .sort((a, b) => a.name.localeCompare(b.name));
        setCableAreas(list);
      }
    );

    return () => {
      unsubDth();
      unsubAreas();
    };
  }, [user, authLoading]);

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

  // Flat searchable list of all DTH villages (marking custom ones)
  const flattenedDthRows = useMemo(() => {
    const customMap = new Map<string, string>();
    customLocations.forEach((c) => {
      const key = `${(c.district || "").toLowerCase()}|${(c.mandal || "").toLowerCase()}|${(c.village || "").toLowerCase()}`;
      customMap.set(key, c.id);
    });

    const rows: {
      district: string;
      mandal: string;
      village: string;
      customDocId?: string;
    }[] = [];

    mergedLocations.forEach((d) => {
      d.mandals.forEach((m) => {
        m.villages.forEach((v) => {
          const key = `${d.district.toLowerCase()}|${m.mandal.toLowerCase()}|${v.toLowerCase()}`;
          rows.push({
            district: d.district,
            mandal: m.mandal,
            village: v,
            customDocId: customMap.get(key),
          });
        });
      });
    });

    const q = dthSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.district.toLowerCase().includes(q) ||
        r.mandal.toLowerCase().includes(q) ||
        r.village.toLowerCase().includes(q)
    );
  }, [mergedLocations, customLocations, dthSearch]);

  const filteredAreas = useMemo(() => {
    const q = areaSearch.trim().toLowerCase();
    if (!q) return cableAreas;
    return cableAreas.filter((a) => a.name.toLowerCase().includes(q));
  }, [cableAreas, areaSearch]);

  const handleAddDthLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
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

    setIsSavingDth(true);
    try {
      await addDoc(collection(db, "dth_locations"), {
        district: dist,
        mandal: mand,
        village: vill,
        adminId: user.uid,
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
      setIsSavingDth(false);
    }
  };

  const handleDeleteDthLocation = async (locId: string, villageName: string) => {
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

  const handleSyncDthFromCustomers = async () => {
    if (!user) return;
    setIsSyncingDth(true);
    try {
      const custSnap = await getDocs(
        query(collection(db, "customers"), where("userId", "==", user.uid))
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
          batch.set(doc(collection(db, "dth_locations")), {
            district: dist,
            mandal: mand,
            village: vill,
            adminId: user.uid,
            createdAt: serverTimestamp(),
          });
          addedCount++;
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
      setIsSyncingDth(false);
    }
  };

  const handleAddCableArea = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const name = newAreaName.trim();
    if (!name) return;

    if (cableAreas.some((a) => a.name.toLowerCase() === name.toLowerCase())) {
      toast({
        variant: "destructive",
        title: "Already exists",
        description: `Area "${name}" is already in your list.`,
      });
      return;
    }

    setIsSavingArea(true);
    try {
      await addDoc(collection(db, "areas"), {
        name,
        userId: user.uid,
        operatorUid: user.uid,
        createdAt: serverTimestamp(),
      });
      setNewAreaName("");
      toast({
        title: "Area Added",
        description: `"${name}" is now available for Cable TV customers.`,
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Failed",
        description: err?.message || "Could not add area.",
      });
    } finally {
      setIsSavingArea(false);
    }
  };

  const handleDeleteCableArea = async (areaId: string, name: string) => {
    try {
      await deleteDoc(doc(db, "areas", areaId));
      toast({
        title: "Deleted",
        description: `Removed area "${name}".`,
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Error",
        description: err?.message || "Could not delete area.",
      });
    }
  };

  const handleSyncCableAreas = async () => {
    if (!user) return;
    setIsSyncingAreas(true);
    try {
      const custSnap = await getDocs(
        query(collection(db, "customers"), where("userId", "==", user.uid))
      );
      const unique = new Set<string>();
      custSnap.docs.forEach((d) => {
        const data = d.data();
        if (data.customerType !== "DTH" && data.area?.trim()) {
          unique.add(data.area.trim());
        }
      });

      const existing = new Set(cableAreas.map((a) => a.name.toLowerCase()));
      const newAreas = [...unique].filter((a) => !existing.has(a.toLowerCase()));

      if (newAreas.length === 0) {
        toast({
          title: "Areas Synced",
          description: "All Cable TV areas are already up to date.",
        });
        return;
      }

      const batch = writeBatch(db);
      newAreas.forEach((name) => {
        batch.set(doc(collection(db, "areas")), {
          name,
          userId: user.uid,
          operatorUid: user.uid,
          createdAt: serverTimestamp(),
        });
      });
      await batch.commit();
      toast({
        title: "Sync Successful",
        description: `${newAreas.length} new Cable area(s) added.`,
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Sync Failed",
        description: err?.message || "Could not sync areas.",
      });
    } finally {
      setIsSyncingAreas(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <MapPin className="h-6 w-6 text-orange-600" />
            Locations Management
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">
            Manage DTH Districts / Mandals / Villages and Cable TV Lines. Changes sync live to the Operator App.
          </p>
        </div>
      </div>

      <Tabs defaultValue="dth" className="space-y-4">
        <TabsList className="grid w-full max-w-md grid-cols-2">
          <TabsTrigger value="dth" className="flex items-center gap-2">
            <SatelliteDish className="h-4 w-4" />
            DTH Locations ({flattenedDthRows.length})
          </TabsTrigger>
          <TabsTrigger value="cable" className="flex items-center gap-2">
            <Tv className="h-4 w-4" />
            Cable TV Areas ({cableAreas.length})
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: DTH LOCATIONS */}
        <TabsContent value="dth" className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <CardTitle className="text-base">Add New DTH Location</CardTitle>
                  <CardDescription>
                    Add a District, Mandal, or Village for DTH customers.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleSyncDthFromCustomers}
                  disabled={isSyncingDth}
                  className="text-xs"
                >
                  {isSyncingDth ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Sync from DTH Customers
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAddDthLocation} className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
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
                      placeholder="New District..."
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
                      placeholder="New Mandal..."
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

                {/* Village */}
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700">Village / Area</label>
                  <Input
                    placeholder="Enter Village name..."
                    value={villageInput}
                    onChange={(e) => setVillageInput(e.target.value)}
                    className="h-9 text-sm"
                  />
                </div>

                <Button
                  type="submit"
                  disabled={isSavingDth}
                  className="h-9 bg-orange-600 hover:bg-orange-700 text-white"
                >
                  {isSavingDth ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="mr-1.5 h-4 w-4" />
                  )}
                  Add DTH Location
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <CardTitle className="text-base">
                    All DTH Locations ({flattenedDthRows.length})
                  </CardTitle>
                  <CardDescription>
                    Includes {AP_LOCATIONS.length} built-in districts and {customLocations.length} custom added locations.
                  </CardDescription>
                </div>
                <div className="relative w-full sm:w-72">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search District, Mandal, Village..."
                    value={dthSearch}
                    onChange={(e) => setDthSearch(e.target.value)}
                    className="pl-8 h-9 text-sm"
                  />
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="rounded-md border max-h-[450px] overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>District</TableHead>
                      <TableHead>Mandal</TableHead>
                      <TableHead>Village / Area</TableHead>
                      <TableHead>Source</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {flattenedDthRows.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center py-6 text-muted-foreground text-sm">
                          No locations found matching &quot;{dthSearch}&quot;.
                        </TableCell>
                      </TableRow>
                    ) : (
                      flattenedDthRows.map((row, idx) => (
                        <TableRow key={`${row.district}-${row.mandal}-${row.village}-${idx}`}>
                          <TableCell className="font-medium text-sm">{row.district}</TableCell>
                          <TableCell className="text-sm">{row.mandal}</TableCell>
                          <TableCell className="font-semibold text-sm">{row.village}</TableCell>
                          <TableCell>
                            {row.customDocId ? (
                              <Badge className="bg-orange-100 text-orange-800 hover:bg-orange-100 border-orange-200 text-[11px]">
                                Custom (Admin/App)
                              </Badge>
                            ) : (
                              <Badge variant="secondary" className="text-[11px]">
                                Built-in AP
                              </Badge>
                            )}
                          </TableCell>
                          <TableCell className="text-right">
                            {row.customDocId ? (
                              <Button
                                variant="ghost"
                                size="sm"
                                onClick={() => handleDeleteDthLocation(row.customDocId!, row.village)}
                                className="h-7 px-2 text-red-600 hover:text-red-700 hover:bg-red-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            ) : (
                              <span className="text-xs text-muted-foreground inline-flex items-center gap-1">
                                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                                Default
                              </span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 2: CABLE TV AREAS */}
        <TabsContent value="cable" className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <CardTitle className="text-base">Add Cable TV Area / Line</CardTitle>
                  <CardDescription>
                    Manage areas/lines for Cable TV customers.
                  </CardDescription>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleSyncCableAreas}
                  disabled={isSyncingAreas}
                  className="text-xs"
                >
                  {isSyncingAreas ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
                  )}
                  Sync from Cable Customers
                </Button>
              </div>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAddCableArea} className="flex gap-2 max-w-md">
                <Input
                  placeholder="Enter new Area / Line name..."
                  value={newAreaName}
                  onChange={(e) => setNewAreaName(e.target.value)}
                  className="h-9 text-sm"
                />
                <Button
                  type="submit"
                  disabled={isSavingArea}
                  className="h-9 bg-orange-600 hover:bg-orange-700 text-white"
                >
                  {isSavingArea ? (
                    <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                  ) : (
                    <Plus className="mr-1.5 h-4 w-4" />
                  )}
                  Add Area
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <CardTitle className="text-base">
                  All Cable TV Areas ({filteredAreas.length})
                </CardTitle>
                <div className="relative w-full sm:w-64">
                  <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search Area / Line..."
                    value={areaSearch}
                    onChange={(e) => setAreaSearch(e.target.value)}
                    className="pl-8 h-9 text-sm"
                  />
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="rounded-md border max-h-[420px] overflow-y-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Area / Line Name</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredAreas.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={2} className="text-center py-6 text-muted-foreground text-sm">
                          No Cable TV areas found.
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredAreas.map((area) => (
                        <TableRow key={area.id}>
                          <TableCell className="font-semibold text-sm">{area.name}</TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDeleteCableArea(area.id, area.name)}
                              className="h-7 px-2 text-red-600 hover:text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          </TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
