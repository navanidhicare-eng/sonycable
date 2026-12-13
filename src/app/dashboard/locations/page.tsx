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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { buildLocationsFromDocs, CustomLocation } from "@/lib/apLocations";
import {
  MapPin,
  Plus,
  Trash2,
  Loader2,
  RefreshCw,
  Search,
  Tv,
  SatelliteDish,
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

  // DTH Locations state (strictly from Firestore dth_locations)
  const [customLocations, setCustomLocations] = useState<DthLocationDoc[]>([]);
  const [districtInput, setDistrictInput] = useState("");
  const [isCustomDistrict, setIsCustomDistrict] = useState(true);
  const [mandalInput, setMandalInput] = useState("");
  const [isCustomMandal, setIsCustomMandal] = useState(true);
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

      const tree = buildLocationsFromDocs(list);
      if (tree.length > 0 && !districtInput) {
        setIsCustomDistrict(false);
        setDistrictInput(tree[0].district);
        if (tree[0].mandals.length > 0) {
          setIsCustomMandal(false);
          setMandalInput(tree[0].mandals[0].mandal);
        }
      }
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

  const locationTree = useMemo(
    () => buildLocationsFromDocs(customLocations),
    [customLocations]
  );

  const availableDistricts = useMemo(
    () => locationTree.map((d) => d.district),
    [locationTree]
  );

  const availableMandals = useMemo(() => {
    if (isCustomDistrict || !districtInput.trim()) return [];
    const found = locationTree.find(
      (d) => d.district.toLowerCase() === districtInput.trim().toLowerCase()
    );
    return found ? found.mandals.map((m) => m.mandal) : [];
  }, [locationTree, districtInput, isCustomDistrict]);

  const filteredDthRows = useMemo(() => {
    const q = dthSearch.trim().toLowerCase();
    const sorted = [...customLocations].sort((a, b) => {
      const d = (a.district || "").localeCompare(b.district || "");
      if (d !== 0) return d;
      const m = (a.mandal || "").localeCompare(b.mandal || "");
      if (m !== 0) return m;
      return (a.village || "").localeCompare(b.village || "");
    });
    if (!q) return sorted;
    return sorted.filter(
      (r) =>
        (r.district || "").toLowerCase().includes(q) ||
        (r.mandal || "").toLowerCase().includes(q) ||
        (r.village || "").toLowerCase().includes(q)
    );
  }, [customLocations, dthSearch]);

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

    const duplicate = customLocations.some(
      (l) =>
        (l.district || "").toLowerCase() === dist.toLowerCase() &&
        (l.mandal || "").toLowerCase() === mand.toLowerCase() &&
        (l.village || "").toLowerCase() === vill.toLowerCase()
    );

    if (duplicate) {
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
      setIsCustomDistrict(false);
      setIsCustomMandal(false);
      toast({
        title: "Location Added",
        description: `"${vill}" (${mand}, ${dist}) is now synced to the Operator App!`,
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
        description: `Removed "${villageName}" from DTH locations.`,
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
      const seen = new Set(
        customLocations.map(
          (l) =>
            `${(l.district || "").toLowerCase()}|${(l.mandal || "").toLowerCase()}|${(l.village || "").toLowerCase()}`
        )
      );

      custSnap.docs.forEach((d) => {
        const data = d.data();
        const dist = (data.district || "").trim();
        const mand = (data.mandal || "").trim();
        const vill = (data.village || "").trim();
        if (!dist || !mand || !vill) return;

        const key = `${dist.toLowerCase()}|${mand.toLowerCase()}|${vill.toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          batch.set(doc(collection(db, "dth_locations")), {
            district: dist,
            mandal: mand,
            village: vill,
            adminId: user.uid,
            createdAt: serverTimestamp(),
          });
          addedCount++;
        }
      });

      if (addedCount > 0) {
        await batch.commit();
        toast({
          title: "Sync Complete",
          description: `${addedCount} location(s) imported from your existing DTH customers.`,
        });
      } else {
        toast({
          title: "All Synced",
          description: "All existing DTH customer locations are already added.",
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
        adminId: user.uid,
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
            Add your own District → Mandal → Village locations. They sync live to the Operator App.
          </p>
        </div>
      </div>

      <Tabs defaultValue="dth" className="space-y-4">
        <TabsList className="grid w-full max-w-md grid-cols-2">
          <TabsTrigger value="dth" className="flex items-center gap-2">
            <SatelliteDish className="h-4 w-4" />
            DTH Locations ({customLocations.length})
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
                  <CardTitle className="text-base">Add District / Mandal / Village</CardTitle>
                  <CardDescription>
                    Enter your area hierarchy below. Only locations added here will show in the Operator App.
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
                    {availableDistricts.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = !isCustomDistrict;
                          setIsCustomDistrict(next);
                          if (next) {
                            setDistrictInput("");
                            setIsCustomMandal(true);
                            setMandalInput("");
                          } else {
                            const d = availableDistricts[0];
                            setDistrictInput(d);
                            const found = locationTree.find((x) => x.district === d);
                            const m = found?.mandals[0]?.mandal || "";
                            setMandalInput(m);
                            setIsCustomMandal(!m);
                          }
                        }}
                        className="text-[11px] font-semibold text-orange-600 hover:underline"
                      >
                        {isCustomDistrict ? "Select Existing" : "+ New District"}
                      </button>
                    )}
                  </div>
                  {isCustomDistrict || availableDistricts.length === 0 ? (
                    <Input
                      placeholder="e.g. Anakapalli"
                      value={districtInput}
                      onChange={(e) => setDistrictInput(e.target.value)}
                      className="h-9 text-sm"
                    />
                  ) : (
                    <Select
                      value={districtInput}
                      onValueChange={(val) => {
                        setDistrictInput(val);
                        const found = locationTree.find((d) => d.district === val);
                        const firstM = found?.mandals[0]?.mandal || "";
                        setMandalInput(firstM);
                        setIsCustomMandal(!firstM);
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
                    {!isCustomDistrict && availableMandals.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const next = !isCustomMandal;
                          setIsCustomMandal(next);
                          setMandalInput(next ? "" : availableMandals[0] || "");
                        }}
                        className="text-[11px] font-semibold text-orange-600 hover:underline"
                      >
                        {isCustomMandal ? "Select Existing" : "+ New Mandal"}
                      </button>
                    )}
                  </div>
                  {isCustomMandal || isCustomDistrict || availableMandals.length === 0 ? (
                    <Input
                      placeholder="e.g. V.Madugula"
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
                    placeholder="e.g. Pothanapudi Agraharam"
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
                  Add Location
                </Button>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <CardTitle className="text-base">
                    Your DTH Locations ({filteredDthRows.length})
                  </CardTitle>
                  <CardDescription>
                    Synced live with the Operator Mobile App.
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
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredDthRows.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={4} className="text-center py-8 text-muted-foreground text-sm">
                          {dthSearch
                            ? `No locations found matching "${dthSearch}".`
                            : 'No locations added yet. Add your District, Mandal & Village above or click "Sync from DTH Customers".'}
                        </TableCell>
                      </TableRow>
                    ) : (
                      filteredDthRows.map((row) => (
                        <TableRow key={row.id}>
                          <TableCell className="font-medium text-sm">{row.district}</TableCell>
                          <TableCell className="text-sm">{row.mandal}</TableCell>
                          <TableCell className="font-semibold text-sm">{row.village}</TableCell>
                          <TableCell className="text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => handleDeleteDthLocation(row.id, row.village || "")}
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
