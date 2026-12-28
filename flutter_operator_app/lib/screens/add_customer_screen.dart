import 'package:cloud_firestore/cloud_firestore.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import '../models/models.dart';
import '../models/ap_locations.dart';
import '../services/sound_service.dart';
import '../services/tenant_queries.dart';
import '../theme/app_theme.dart';
import '../widgets/app_feedback.dart';
import '../widgets/barcode_scanner_modal.dart';

class AddCustomerScreen extends StatefulWidget {
  final String operatorName;
  final String operatorUid;
  final String? adminId;

  const AddCustomerScreen({
    super.key,
    required this.operatorName,
    required this.operatorUid,
    this.adminId,
  });

  @override
  State<AddCustomerScreen> createState() => _AddCustomerScreenState();
}

class _AddCustomerScreenState extends State<AddCustomerScreen> {
  final _formKey = GlobalKey<FormState>();

  final _nameController = TextEditingController();
  final _mobileController = TextEditingController();
  final _stbController = TextEditingController();
  final _customerIdController = TextEditingController();
  final _gtplIdController = TextEditingController();
  final _balanceController = TextEditingController(text: "0");
  final _balanceNoteController = TextEditingController();
  final _customAreaController = TextEditingController();
  final _landmarkController = TextEditingController();
  final _customVillageController = TextEditingController();

  String _customerType = "CABLE";
  String? _selectedArea;
  bool _isCustomArea = false;
  bool _isCustomVillage = false;
  String? _selectedDistrict;
  String? _selectedMandal;
  String? _selectedVillage;
  CablePackage? _selectedPackage;

  bool _setCustomDates = false;
  DateTime? _lastRechargeDate;
  DateTime? _expiryDate;

  bool _isLoadingAreas = true;
  List<String> _availableAreas = [];
  List<CablePackage> _availablePackages = [];
  List<DistrictLocationData> _dthLocations = [];
  bool _isSubmitting = false;

  @override
  void initState() {
    super.initState();
    _loadAreasAndPackages();
  }

  void _initDthLocations() {
    if (_dthLocations.isNotEmpty) {
      _selectedDistrict = _dthLocations.first.district;
      final mList = ApLocations.getMandalsFrom(_dthLocations, _selectedDistrict!);
      if (mList.isNotEmpty) {
        _selectedMandal = mList.first;
        final vList = ApLocations.getVillagesFrom(_dthLocations, _selectedDistrict!, _selectedMandal!);
        if (vList.isNotEmpty) {
          _selectedVillage = vList.first;
        }
      }
    }
  }

  @override
  void dispose() {
    _nameController.dispose();
    _mobileController.dispose();
    _stbController.dispose();
    _customerIdController.dispose();
    _gtplIdController.dispose();
    _balanceController.dispose();
    _balanceNoteController.dispose();
    _customAreaController.dispose();
    _landmarkController.dispose();
    _customVillageController.dispose();
    super.dispose();
  }

  Future<void> _loadAreasAndPackages() async {
    try {
      final targetAdmin = TenantQueries.resolveAdminId(widget.adminId);
      final areasSnap = await TenantQueries.areasGet(targetAdmin);
      final Set<String> areaSet = {};
      for (var d in areasSnap.docs) {
        final data = d.data() as Map<String, dynamic>;
        final name = (data['name'] ?? data['areaName'] ?? d.id).toString().trim();
        if (name.isNotEmpty) areaSet.add(name);
      }

      final packagesSnap = await TenantQueries.packagesGet(targetAdmin);
      final pkgList = packagesSnap.docs.map((d) => CablePackage.fromFirestore(d)).toList();

      final dthLocSnap = await FirebaseFirestore.instance.collection('dth_locations').get();
      final liveDthLocs = ApLocations.buildFromDocs(
        dthLocSnap.docs.map((d) => d.data()).toList(),
      );

      if (mounted) {
        setState(() {
          _availableAreas = areaSet.toList()..sort();
          if (_availableAreas.isNotEmpty) {
            _selectedArea = _availableAreas.first;
          }
          _availablePackages = pkgList;
          _dthLocations = liveDthLocs;
          _initDthLocations();
          _isLoadingAreas = false;
        });
      }
    } catch (e) {
      debugPrint("Error loading areas/packages: $e");
      if (mounted) setState(() => _isLoadingAreas = false);
    }
  }

  Future<void> _scanBarcodeFor({required bool isStb}) async {
    if (kIsWeb) {
      AppFeedback.info(
        context,
        "Camera scan works on Android mobile. Enter ${isStb ? 'STB ID' : 'VC Number'} manually on Web.",
      );
      return;
    }

    final code = await BarcodeScannerModal.scan(
      context,
      title: isStb ? "Scan STB Barcode" : "Scan VC Barcode",
    );
    if (code != null && code.trim().isNotEmpty) {
      setState(() {
        if (isStb) {
          _stbController.text = code.trim();
          if (_customerIdController.text.trim().isEmpty) {
            _customerIdController.text = code.trim();
          }
        } else {
          _gtplIdController.text = code.trim();
          if (_customerIdController.text.trim().isEmpty && _stbController.text.trim().isEmpty) {
            _customerIdController.text = code.trim();
          }
        }
      });
    }
  }

  Future<void> _pickDate({required bool isRechargeDate}) async {
    final now = DateTime.now();
    final initial = isRechargeDate
        ? (_lastRechargeDate ?? now)
        : (_expiryDate ?? now.add(const Duration(days: 30)));
    final picked = await showDatePicker(
      context: context,
      initialDate: initial,
      firstDate: DateTime(now.year - 2),
      lastDate: DateTime(now.year + 5),
      builder: (context, child) {
        return Theme(
          data: Theme.of(context).copyWith(
            colorScheme: const ColorScheme.light(
              primary: AppColors.primary,
              onPrimary: Colors.white,
              onSurface: AppColors.textPrimary,
            ),
          ),
          child: child!,
        );
      },
    );

    if (picked != null) {
      setState(() {
        if (isRechargeDate) {
          _lastRechargeDate = picked;
          _expiryDate = picked.add(const Duration(days: 30));
        } else {
          _expiryDate = picked;
        }
      });
    }
  }

  Future<void> _submitCustomer() async {
    if (!_formKey.currentState!.validate()) return;

    String area = "";
    String? district;
    String? mandal;
    String? village;
    String? landmark;

    if (_customerType == "DTH") {
      district = _selectedDistrict ?? "";
      mandal = _selectedMandal ?? "";
      village = _isCustomVillage ? _customVillageController.text.trim() : (_selectedVillage ?? "");
      landmark = _landmarkController.text.trim();

      if (district.isEmpty || mandal.isEmpty) {
        AppFeedback.error(context, "Please select District and Mandal.");
        return;
      }
      if (village.isEmpty) {
        village = mandal;
      }
      area = [village, mandal, district].where((s) => s.isNotEmpty).join(", ");
    } else {
      area = _isCustomArea ? _customAreaController.text.trim() : (_selectedArea ?? "");
      if (area.isEmpty) {
        AppFeedback.error(context, "Please select or enter an Area / Line.");
        return;
      }
    }

    setState(() => _isSubmitting = true);

    try {
      final name = _nameController.text.trim();
      final mobile = _mobileController.text.trim();
      final stbId = _stbController.text.trim();
      final gtplId = _gtplIdController.text.trim();
      final customerId = _customerIdController.text.trim().isNotEmpty
          ? _customerIdController.text.trim()
          : (stbId.isNotEmpty ? stbId : (gtplId.isNotEmpty ? gtplId : mobile));
      final balance = double.tryParse(_balanceController.text.trim()) ?? 0.0;

      if (stbId.isEmpty && gtplId.isEmpty && _customerIdController.text.trim().isEmpty) {
        if (mounted) {
          setState(() => _isSubmitting = false);
          AppFeedback.error(context, "Please enter STB ID or STB VC Number.");
        }
        return;
      }

      final targetAdminId = (widget.adminId != null && widget.adminId!.isNotEmpty)
          ? widget.adminId!
          : widget.operatorUid;

      // Duplicate Check (scoped to current operator tenant)
      final dupSnap = await FirebaseFirestore.instance
          .collection('customers')
          .where('adminId', isEqualTo: targetAdminId)
          .get();
      final hasDup = dupSnap.docs.any(
        (d) => (d.data()['customerId'] ?? '').toString().trim() == customerId,
      );

      if (hasDup) {
        if (mounted) {
          setState(() => _isSubmitting = false);
          AppFeedback.error(
            context,
            "Customer ID '$customerId' already exists.",
          );
        }
        return;
      }

      // Add to Firestore
      final newDocRef = FirebaseFirestore.instance.collection('customers').doc();
      await newDocRef.set({
        'name': name,
        'mobile': mobile,
        'stbId': stbId,
        'customerId': customerId,
        'gtplId': gtplId.isNotEmpty ? gtplId : null,
        'area': area,
        'district': _customerType == "DTH" ? district : null,
        'mandal': _customerType == "DTH" ? mandal : null,
        'village': _customerType == "DTH" ? village : null,
        'landmark': _customerType == "DTH" && landmark != null && landmark.isNotEmpty ? landmark : null,
        'balanceAmount': balance,
        if (_balanceNoteController.text.trim().isNotEmpty)
          'openingDueNote': _balanceNoteController.text.trim(),
        'customerType': _customerType,
        'packageName': _selectedPackage?.name,
        'packageAmount': _selectedPackage?.price,
        'lastRechargeDate': _setCustomDates && _lastRechargeDate != null ? Timestamp.fromDate(_lastRechargeDate!) : null,
        'expiryDate': _setCustomDates && _expiryDate != null ? Timestamp.fromDate(_expiryDate!) : null,
        'userId': targetAdminId,
        'adminId': targetAdminId,
        'operatorUid': widget.operatorUid,
        'operatorName': widget.operatorName,
        'createdAt': FieldValue.serverTimestamp(),
        'updatedAt': FieldValue.serverTimestamp(),
      });

      // Also ensure custom DTH village is persisted to dth_locations collection
      if (_customerType == "DTH" && _isCustomVillage && district != null && mandal != null && village != null && village.isNotEmpty) {
        try {
          final existingVillages = ApLocations.getVillagesFrom(_dthLocations, district, mandal);
          if (!existingVillages.any((v) => v.toLowerCase() == village!.toLowerCase())) {
            await FirebaseFirestore.instance.collection('dth_locations').add({
              'district': district,
              'mandal': mandal,
              'village': village,
              'adminId': targetAdminId,
              'createdAt': FieldValue.serverTimestamp(),
            });
          }
        } catch (e) {
          debugPrint("Error saving custom DTH location: $e");
        }
      }

      // Also ensure the custom area is persisted to areas collection if new (Cable only)
      if (_customerType == "CABLE" && _isCustomArea && area.isNotEmpty) {
        try {
          await FirebaseFirestore.instance.collection('areas').add({
            'name': area,
            'operatorUid': widget.operatorUid,
            'operatorName': widget.operatorName,
            'createdAt': FieldValue.serverTimestamp(),
          });
        } catch (_) {}
      }

      SoundService.playSuccessSound();

      if (mounted) {
        AppFeedback.success(context, "Customer '$name' added.");
        Navigator.pop(context, true);
      }
    } catch (e) {
      debugPrint("Error saving customer: $e");
      if (mounted) {
        setState(() => _isSubmitting = false);
        AppFeedback.error(context, AppFeedback.friendlyError(e));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final dateFormat = DateFormat('dd MMM yyyy');

    return Scaffold(
      backgroundColor: AppColors.background,
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0,
        leading: IconButton(
          icon: const Icon(Icons.arrow_back_ios_new_rounded, color: AppColors.textPrimary, size: 20),
          onPressed: () => Navigator.pop(context),
        ),
        title: const Text(
          "Add New Customer",
          style: TextStyle(fontWeight: FontWeight.bold, fontSize: 18, color: AppColors.textPrimary),
        ),
      ),
      body: _isLoadingAreas
          ? const Center(child: CircularProgressIndicator(color: AppColors.primary))
          : Form(
              key: _formKey,
              child: ListView(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
                children: [
                  // Customer Type Toggle
                  _buildSectionHeader("CUSTOMER TYPE"),
                  Container(
                    margin: const EdgeInsets.only(top: 8, bottom: 16),
                    padding: const EdgeInsets.all(4),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(color: AppColors.border),
                    ),
                    child: Row(
                      children: [
                        Expanded(
                          child: InkWell(
                            onTap: () => setState(() => _customerType = "CABLE"),
                            borderRadius: BorderRadius.circular(8),
                            child: Container(
                              padding: const EdgeInsets.symmetric(vertical: 10),
                              decoration: BoxDecoration(
                                color: _customerType == "CABLE" ? AppColors.primary : Colors.transparent,
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Row(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  Icon(
                                    Icons.tv_rounded,
                                    size: 16,
                                    color: _customerType == "CABLE" ? Colors.white : AppColors.textSecondary,
                                  ),
                                  const SizedBox(width: 6),
                                  Text(
                                    "Cable TV",
                                    style: TextStyle(
                                      color: _customerType == "CABLE" ? Colors.white : AppColors.textSecondary,
                                      fontWeight: FontWeight.bold,
                                      fontSize: 13,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                        Expanded(
                          child: InkWell(
                            onTap: () => setState(() => _customerType = "DTH"),
                            borderRadius: BorderRadius.circular(8),
                            child: Container(
                              padding: const EdgeInsets.symmetric(vertical: 10),
                              decoration: BoxDecoration(
                                color: _customerType == "DTH" ? AppColors.primary : Colors.transparent,
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Row(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: [
                                  Icon(
                                    Icons.satellite_alt_rounded,
                                    size: 16,
                                    color: _customerType == "DTH" ? Colors.white : AppColors.textSecondary,
                                  ),
                                  const SizedBox(width: 6),
                                  Text(
                                    "DTH",
                                    style: TextStyle(
                                      color: _customerType == "DTH" ? Colors.white : AppColors.textSecondary,
                                      fontWeight: FontWeight.bold,
                                      fontSize: 13,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),

                  // Basic Details Card
                  _buildSectionHeader("PERSONAL DETAILS"),
                  Container(
                    margin: const EdgeInsets.only(top: 8, bottom: 16),
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: AppColors.border),
                      boxShadow: AppColors.cardShadow,
                    ),
                    child: Column(
                      children: [
                        TextFormField(
                          controller: _nameController,
                          textCapitalization: TextCapitalization.words,
                          style: const TextStyle(color: AppColors.textPrimary, fontSize: 14),
                          decoration: _buildInputDecoration(
                            label: "Customer Name *",
                            hint: "Enter customer full name",
                            prefixIcon: Icons.person_outline_rounded,
                          ),
                          validator: (val) {
                            if (val == null || val.trim().isEmpty) return "Customer name is required";
                            return null;
                          },
                        ),
                        const SizedBox(height: 14),
                        TextFormField(
                          controller: _mobileController,
                          keyboardType: TextInputType.phone,
                          style: const TextStyle(color: AppColors.textPrimary, fontSize: 14),
                          decoration: _buildInputDecoration(
                            label: "Mobile Number *",
                            hint: "10-digit mobile number",
                            prefixIcon: Icons.phone_android_rounded,
                          ),
                          validator: (val) {
                            if (val == null || val.trim().isEmpty) return "Mobile number is required";
                            if (val.trim().length < 10) return "Enter a valid 10-digit mobile number";
                            return null;
                          },
                        ),
                      ],
                    ),
                  ),

                  // When Cable TV is selected:
                  if (_customerType == "CABLE") ...[
                    // Box & Connection Info Card
                    _buildSectionHeader("BOX & CONNECTION INFO"),
                    Container(
                      margin: const EdgeInsets.only(top: 8, bottom: 16),
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: AppColors.border),
                        boxShadow: AppColors.cardShadow,
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Expanded(
                                child: TextFormField(
                                  controller: _customerIdController,
                                  style: const TextStyle(color: AppColors.textPrimary, fontSize: 14),
                                  decoration: _buildInputDecoration(
                                    label: "Customer ID",
                                    hint: "e.g. 578",
                                    prefixIcon: Icons.badge_outlined,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: _isCustomArea
                                    ? TextFormField(
                                        controller: _customAreaController,
                                        style: const TextStyle(color: AppColors.textPrimary, fontSize: 13.5),
                                        decoration: _buildInputDecoration(
                                          label: "Area / Line *",
                                          hint: "e.g. LINE-10",
                                          prefixIcon: Icons.edit_location_alt_outlined,
                                          suffixIcon: IconButton(
                                            icon: const Icon(Icons.close_rounded, size: 18, color: AppColors.textMuted),
                                            tooltip: "Select from list",
                                            onPressed: () => setState(() => _isCustomArea = false),
                                          ),
                                        ),
                                        validator: (val) {
                                          if (_customerType == "CABLE" && _isCustomArea && (val == null || val.trim().isEmpty)) {
                                            return "Area required";
                                          }
                                          return null;
                                        },
                                      )
                                    : DropdownButtonFormField<String>(
                                        value: _selectedArea,
                                        isExpanded: true,
                                        isDense: true,
                                        decoration: _buildInputDecoration(
                                          label: "Area / Line *",
                                          hint: "Choose area",
                                          prefixIcon: Icons.location_on_outlined,
                                        ),
                                        items: _availableAreas.map((area) {
                                          return DropdownMenuItem(
                                            value: area,
                                            child: Text(
                                              area,
                                              overflow: TextOverflow.ellipsis,
                                              maxLines: 1,
                                              style: const TextStyle(color: AppColors.textPrimary, fontSize: 13),
                                            ),
                                          );
                                        }).toList(),
                                        onChanged: (val) => setState(() => _selectedArea = val),
                                        validator: (val) {
                                          if (_customerType == "CABLE" && !_isCustomArea && (val == null || val.trim().isEmpty)) {
                                            return "Area required";
                                          }
                                          return null;
                                        },
                                      ),
                              ),
                            ],
                          ),
                          if (!_isCustomArea) ...[
                            const SizedBox(height: 4),
                            Align(
                              alignment: Alignment.centerRight,
                              child: TextButton.icon(
                                onPressed: () => setState(() => _isCustomArea = true),
                                icon: const Icon(Icons.add, size: 14, color: AppColors.primary),
                                label: const Text(
                                  "+ Enter New Custom Area",
                                  style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.bold, color: AppColors.primary),
                                ),
                                style: TextButton.styleFrom(
                                  padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 0),
                                  visualDensity: VisualDensity.compact,
                                ),
                              ),
                            ),
                          ],
                          const SizedBox(height: 14),
                          TextFormField(
                            controller: _stbController,
                            style: const TextStyle(color: AppColors.textPrimary, fontSize: 14),
                            decoration: _buildInputDecoration(
                              label: "STB ID (Set Top Box Number)",
                              hint: "Enter or scan full STB ID",
                              prefixIcon: Icons.live_tv_outlined,
                              suffixIcon: IconButton(
                                icon: const Icon(Icons.qr_code_scanner_rounded, color: AppColors.primary),
                                tooltip: "Scan STB Barcode",
                                onPressed: () => _scanBarcodeFor(isStb: true),
                              ),
                            ),
                            onChanged: (val) {
                              if (_customerIdController.text.trim().isEmpty) {
                                _customerIdController.text = val.trim();
                              }
                            },
                          ),
                          const SizedBox(height: 14),
                          TextFormField(
                            controller: _gtplIdController,
                            style: const TextStyle(color: AppColors.textPrimary, fontSize: 14),
                            decoration: _buildInputDecoration(
                              label: "STB VC Number (Smart Card)",
                              hint: "Enter or scan full VC Number",
                              prefixIcon: Icons.sim_card_outlined,
                              suffixIcon: IconButton(
                                icon: const Icon(Icons.qr_code_scanner_rounded, color: AppColors.primary),
                                tooltip: "Scan VC Barcode",
                                onPressed: () => _scanBarcodeFor(isStb: false),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ] else ...[
                    // When DTH (Dish TV) is selected:
                    _buildSectionHeader("DTH LOCATION DETAILS"),
                    Container(
                      margin: const EdgeInsets.only(top: 8, bottom: 16),
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: AppColors.border),
                        boxShadow: AppColors.cardShadow,
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          // District & Mandal Row
                          Row(
                            children: [
                              Expanded(
                                child: DropdownButtonFormField<String>(
                                  key: ValueKey("dist_$_selectedDistrict"),
                                  initialValue: _selectedDistrict,
                                  isExpanded: true,
                                  isDense: true,
                                  decoration: _buildInputDecoration(
                                    label: "District *",
                                    hint: "Select District",
                                    prefixIcon: Icons.map_outlined,
                                  ),
                                  items: _dthLocations.map((d) => d.district).map((d) {
                                    return DropdownMenuItem(
                                      value: d,
                                      child: Text(
                                        d,
                                        overflow: TextOverflow.ellipsis,
                                        maxLines: 1,
                                        style: const TextStyle(color: AppColors.textPrimary, fontSize: 13),
                                      ),
                                    );
                                  }).toList(),
                                  onChanged: (val) {
                                    if (val != null) {
                                      setState(() {
                                        _selectedDistrict = val;
                                        final mList = ApLocations.getMandalsFrom(_dthLocations, val);
                                        _selectedMandal = mList.isNotEmpty ? mList.first : null;
                                        final vList = _selectedMandal != null
                                            ? ApLocations.getVillagesFrom(_dthLocations, val, _selectedMandal!)
                                            : <String>[];
                                        _selectedVillage = vList.isNotEmpty ? vList.first : null;
                                      });
                                    }
                                  },
                                ),
                              ),
                              const SizedBox(width: 12),
                              Expanded(
                                child: DropdownButtonFormField<String>(
                                  key: ValueKey("mandal_${_selectedDistrict}_$_selectedMandal"),
                                  initialValue: _selectedMandal,
                                  isExpanded: true,
                                  isDense: true,
                                  decoration: _buildInputDecoration(
                                    label: "Mandal *",
                                    hint: "Select Mandal",
                                    prefixIcon: Icons.domain_outlined,
                                  ),
                                  items: (_selectedDistrict != null
                                          ? ApLocations.getMandalsFrom(_dthLocations, _selectedDistrict!)
                                          : <String>[])
                                      .map((m) {
                                    return DropdownMenuItem(
                                      value: m,
                                      child: Text(
                                        m,
                                        overflow: TextOverflow.ellipsis,
                                        maxLines: 1,
                                        style: const TextStyle(color: AppColors.textPrimary, fontSize: 13),
                                      ),
                                    );
                                  }).toList(),
                                  onChanged: (val) {
                                    if (val != null) {
                                      setState(() {
                                        _selectedMandal = val;
                                        final vList = ApLocations.getVillagesFrom(_dthLocations, _selectedDistrict!, val);
                                        _selectedVillage = vList.isNotEmpty ? vList.first : null;
                                      });
                                    }
                                  },
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 14),
                          // Village / Area
                          _isCustomVillage
                              ? TextFormField(
                                  controller: _customVillageController,
                                  style: const TextStyle(color: AppColors.textPrimary, fontSize: 14),
                                  decoration: _buildInputDecoration(
                                    label: "Custom Village / Area Name *",
                                    hint: "e.g. Village name",
                                    prefixIcon: Icons.location_city_outlined,
                                    suffixIcon: IconButton(
                                      icon: const Icon(Icons.close_rounded, size: 18, color: AppColors.textMuted),
                                      tooltip: "Select from list",
                                      onPressed: () => setState(() => _isCustomVillage = false),
                                    ),
                                  ),
                                  validator: (val) {
                                    if (_customerType == "DTH" && _isCustomVillage && (val == null || val.trim().isEmpty)) {
                                      return "Village required";
                                    }
                                    return null;
                                  },
                                )
                              : DropdownButtonFormField<String>(
                                  key: ValueKey("village_${_selectedDistrict}_${_selectedMandal}_$_selectedVillage"),
                                  initialValue: _selectedVillage,
                                  isExpanded: true,
                                  isDense: true,
                                  decoration: _buildInputDecoration(
                                    label: "Village / Area *",
                                    hint: "Select Village",
                                    prefixIcon: Icons.location_city_outlined,
                                  ),
                                  items: (_selectedDistrict != null && _selectedMandal != null
                                          ? ApLocations.getVillagesFrom(_dthLocations, _selectedDistrict!, _selectedMandal!)
                                          : <String>[])
                                      .map((v) {
                                    return DropdownMenuItem(
                                      value: v,
                                      child: Text(
                                        v,
                                        overflow: TextOverflow.ellipsis,
                                        maxLines: 1,
                                        style: const TextStyle(color: AppColors.textPrimary, fontSize: 13),
                                      ),
                                    );
                                  }).toList(),
                                  onChanged: (val) => setState(() => _selectedVillage = val),
                                ),
                          if (!_isCustomVillage) ...[
                            const SizedBox(height: 4),
                            Align(
                              alignment: Alignment.centerRight,
                              child: TextButton.icon(
                                onPressed: () => setState(() => _isCustomVillage = true),
                                icon: const Icon(Icons.add, size: 14, color: AppColors.primary),
                                label: const Text(
                                  "+ Enter Custom Village",
                                  style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.bold, color: AppColors.primary),
                                ),
                                style: TextButton.styleFrom(
                                  padding: const EdgeInsets.symmetric(horizontal: 4, vertical: 0),
                                  visualDensity: VisualDensity.compact,
                                ),
                              ),
                            ),
                          ],
                          const SizedBox(height: 14),
                          // Landmark Text Box
                          TextFormField(
                            controller: _landmarkController,
                            style: const TextStyle(color: AppColors.textPrimary, fontSize: 14),
                            decoration: _buildInputDecoration(
                              label: "Landmark (Optional)",
                              hint: "e.g. Near Water Tank, Beside Temple",
                              prefixIcon: Icons.near_me_outlined,
                            ),
                          ),
                        ],
                      ),
                    ),

                    // STB & Connection Info for DTH
                    _buildSectionHeader("BOX & CONNECTION INFO"),
                    Container(
                      margin: const EdgeInsets.only(top: 8, bottom: 16),
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: AppColors.border),
                        boxShadow: AppColors.cardShadow,
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          TextFormField(
                            controller: _customerIdController,
                            style: const TextStyle(color: AppColors.textPrimary, fontSize: 14),
                            decoration: _buildInputDecoration(
                              label: "Customer ID",
                              hint: "e.g. 578",
                              prefixIcon: Icons.badge_outlined,
                            ),
                          ),
                          const SizedBox(height: 14),
                          TextFormField(
                            controller: _stbController,
                            style: const TextStyle(color: AppColors.textPrimary, fontSize: 14),
                            decoration: _buildInputDecoration(
                              label: "STB ID (Set Top Box Number)",
                              hint: "Enter or scan full STB ID",
                              prefixIcon: Icons.live_tv_outlined,
                              suffixIcon: IconButton(
                                icon: const Icon(Icons.qr_code_scanner_rounded, color: AppColors.primary),
                                tooltip: "Scan STB Barcode",
                                onPressed: () => _scanBarcodeFor(isStb: true),
                              ),
                            ),
                            onChanged: (val) {
                              if (_customerIdController.text.trim().isEmpty) {
                                _customerIdController.text = val.trim();
                              }
                            },
                          ),
                          const SizedBox(height: 14),
                          TextFormField(
                            controller: _gtplIdController,
                            style: const TextStyle(color: AppColors.textPrimary, fontSize: 14),
                            decoration: _buildInputDecoration(
                              label: "STB VC Number (Smart Card)",
                              hint: "Enter or scan full VC Number",
                              prefixIcon: Icons.sim_card_outlined,
                              suffixIcon: IconButton(
                                icon: const Icon(Icons.qr_code_scanner_rounded, color: AppColors.primary),
                                tooltip: "Scan VC Barcode",
                                onPressed: () => _scanBarcodeFor(isStb: false),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],

                  // Billing & Dates Card
                  _buildSectionHeader("BILLING & SUBSCRIPTION"),
                  Container(
                    margin: const EdgeInsets.only(top: 8, bottom: 24),
                    padding: const EdgeInsets.all(16),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(color: AppColors.border),
                      boxShadow: AppColors.cardShadow,
                    ),
                    child: Column(
                      children: [
                        if (_availablePackages.isNotEmpty) ...[
                          DropdownButtonFormField<CablePackage>(
                            initialValue: _selectedPackage,
                            decoration: _buildInputDecoration(
                              label: "Select Package (Optional)",
                              hint: "Choose a package",
                              prefixIcon: Icons.layers_outlined,
                            ),
                            items: _availablePackages.map((pkg) {
                              return DropdownMenuItem(
                                value: pkg,
                                child: Text(
                                  "${pkg.name} — ₹${pkg.price.toInt()}",
                                  style: const TextStyle(color: AppColors.textPrimary, fontSize: 13.5),
                                ),
                              );
                            }).toList(),
                            onChanged: (pkg) => setState(() => _selectedPackage = pkg),
                          ),
                          const SizedBox(height: 14),
                        ],
                        TextFormField(
                          controller: _balanceController,
                          keyboardType: TextInputType.number,
                          style: const TextStyle(color: AppColors.textPrimary, fontSize: 14),
                          decoration: _buildInputDecoration(
                            label: "Opening Due / Balance (₹)",
                            hint: "0",
                            prefixIcon: Icons.currency_rupee_rounded,
                          ),
                        ),
                        const SizedBox(height: 12),
                        TextFormField(
                          controller: _balanceNoteController,
                          textCapitalization: TextCapitalization.sentences,
                          style: const TextStyle(color: AppColors.textPrimary, fontSize: 14),
                          decoration: _buildInputDecoration(
                            label: "Due Reason / Note (Optional)",
                            hint: "e.g. New Connection",
                            prefixIcon: Icons.notes_rounded,
                          ),
                        ),
                        const SizedBox(height: 14),
                        // Existing Recharge Toggle
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: const [
                                  Text("Already Recharged?", style: TextStyle(fontWeight: FontWeight.bold, fontSize: 13, color: AppColors.textPrimary)),
                                  Text("Turn ON only if migrating an active pack", style: TextStyle(color: AppColors.textMuted, fontSize: 10.5)),
                                ],
                              ),
                            ),
                            Switch.adaptive(
                              value: _setCustomDates,
                              activeColor: AppColors.primary,
                              onChanged: (val) {
                                setState(() {
                                  _setCustomDates = val;
                                  if (val && _lastRechargeDate == null) {
                                    _lastRechargeDate = DateTime.now();
                                    _expiryDate = DateTime.now().add(const Duration(days: 30));
                                  }
                                });
                              },
                            ),
                          ],
                        ),
                        if (_setCustomDates) ...[
                          const SizedBox(height: 10),
                          Row(
                            children: [
                              Expanded(
                                child: InkWell(
                                  onTap: () => _pickDate(isRechargeDate: true),
                                  borderRadius: BorderRadius.circular(10),
                                  child: Container(
                                    padding: const EdgeInsets.all(12),
                                    decoration: BoxDecoration(
                                      color: AppColors.inputBg,
                                      borderRadius: BorderRadius.circular(10),
                                      border: Border.all(color: AppColors.border),
                                    ),
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        const Text("Last Recharge", style: TextStyle(color: AppColors.textMuted, fontSize: 11)),
                                        const SizedBox(height: 4),
                                        Row(
                                          children: [
                                            const Icon(Icons.calendar_today_rounded, size: 14, color: AppColors.primary),
                                            const SizedBox(width: 6),
                                            Text(
                                              _lastRechargeDate != null ? dateFormat.format(_lastRechargeDate!) : "Select",
                                              style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 12, color: AppColors.textPrimary),
                                            ),
                                          ],
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                              ),
                              const SizedBox(width: 10),
                              Expanded(
                                child: InkWell(
                                  onTap: () => _pickDate(isRechargeDate: false),
                                  borderRadius: BorderRadius.circular(10),
                                  child: Container(
                                    padding: const EdgeInsets.all(12),
                                    decoration: BoxDecoration(
                                      color: AppColors.inputBg,
                                      borderRadius: BorderRadius.circular(10),
                                      border: Border.all(color: AppColors.border),
                                    ),
                                    child: Column(
                                      crossAxisAlignment: CrossAxisAlignment.start,
                                      children: [
                                        const Text("Expiry Date", style: TextStyle(color: AppColors.textMuted, fontSize: 11)),
                                        const SizedBox(height: 4),
                                        Row(
                                          children: [
                                            const Icon(Icons.event_available_rounded, size: 14, color: Color(0xFF16A34A)),
                                            const SizedBox(width: 6),
                                            Text(
                                              _expiryDate != null ? dateFormat.format(_expiryDate!) : "Select",
                                              style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 12, color: AppColors.textPrimary),
                                            ),
                                          ],
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ],
                    ),
                  ),

                  // Submit Button
                  SizedBox(
                    height: 50,
                    child: ElevatedButton(
                      onPressed: _isSubmitting ? null : _submitCustomer,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: AppColors.primary,
                        foregroundColor: Colors.white,
                        elevation: 3,
                        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      ),
                      child: _isSubmitting
                          ? const Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                SizedBox(width: 20, height: 20, child: CircularProgressIndicator(color: Colors.white, strokeWidth: 2.2)),
                                SizedBox(width: 12),
                                Text("Saving Customer...", style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
                              ],
                            )
                          : const Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Icon(Icons.person_add_alt_1_rounded, size: 20),
                                SizedBox(width: 8),
                                Text("Save & Register Customer", style: TextStyle(fontWeight: FontWeight.bold, fontSize: 15)),
                              ],
                            ),
                    ),
                  ),
                  const SizedBox(height: 32),
                ],
              ),
            ),
    );
  }

  Widget _buildSectionHeader(String title) {
    return Text(
      title,
      style: const TextStyle(
        fontSize: 11,
        fontWeight: FontWeight.w900,
        letterSpacing: 0.8,
        color: AppColors.textSecondary,
      ),
    );
  }

  InputDecoration _buildInputDecoration({
    required String label,
    required String hint,
    required IconData prefixIcon,
    Widget? suffixIcon,
  }) {
    return InputDecoration(
      labelText: label,
      labelStyle: const TextStyle(color: AppColors.textSecondary, fontSize: 13),
      hintText: hint,
      hintStyle: const TextStyle(color: AppColors.textMuted, fontSize: 13),
      prefixIcon: Icon(prefixIcon, color: AppColors.primary, size: 20),
      suffixIcon: suffixIcon,
      filled: true,
      fillColor: AppColors.inputBg,
      contentPadding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(color: AppColors.border),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(color: AppColors.primary, width: 1.5),
      ),
      errorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(color: AppColors.danger),
      ),
      focusedErrorBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(10),
        borderSide: const BorderSide(color: AppColors.danger, width: 1.5),
      ),
    );
  }
}
