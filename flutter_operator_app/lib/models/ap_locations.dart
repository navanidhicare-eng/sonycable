class MandalData {
  final String mandal;
  final List<String> villages;

  const MandalData({
    required this.mandal,
    required this.villages,
  });
}

class DistrictLocationData {
  final String district;
  final List<MandalData> mandals;

  const DistrictLocationData({
    required this.district,
    required this.mandals,
  });
}

class ApLocations {
  static const List<DistrictLocationData> list = [
    DistrictLocationData(
      district: "Anakapalli",
      mandals: [
        MandalData(
          mandal: "V.Madugula",
          villages: [
            "Pothanapudi Agraharam",
            "V.Madugula",
            "Jaggampeta",
            "Kinthada",
            "Madugula",
            "M.Kothapalli",
            "Goruvanipalem",
            "Sankaram",
          ],
        ),
        MandalData(
          mandal: "Cheedikada",
          villages: [
            "Cheedikada",
            "Appalarajupuram",
            "Dibidi",
            "Jayamangalam",
            "Konam",
            "Lakkavaram",
            "Vechalam",
          ],
        ),
        MandalData(
          mandal: "Chodavaram",
          villages: [
            "Chodavaram",
            "Govada",
            "Gajuwaka Agraharam",
            "Jangalapalle",
            "Lakkavaram",
            "Vaddadi",
          ],
        ),
        MandalData(
          mandal: "Anakapalli",
          villages: [
            "Anakapalli Town",
            "Bowluwada",
            "Gaviravaram",
            "Koduru",
            "Marturu",
            "Rebaka",
            "Thotada",
          ],
        ),
        MandalData(
          mandal: "Kothapattu / Devarapalli",
          villages: [
            "Devarapalli",
            "Kothapattu",
            "Raiwada",
            "Tarikura",
            "Tenugupudi",
          ],
        ),
        MandalData(
          mandal: "Kasimkota",
          villages: [
            "Kasimkota",
            "Bayyavaram",
            "Tallapalem",
            "Cherlopalem",
            "Vedurupaka",
          ],
        ),
        MandalData(
          mandal: "Yelamanchili",
          villages: [
            "Yelamanchili",
            "Etikoppaka",
            "Kokkirapalli",
            "Somalingapalem",
          ],
        ),
      ],
    ),
    DistrictLocationData(
      district: "Visakhapatnam",
      mandals: [
        MandalData(
          mandal: "Gajuwaka",
          villages: ["Gajuwaka", "Agnampudi", "Duvvada", "Vadlapudi"],
        ),
        MandalData(
          mandal: "Pendurthi",
          villages: ["Pendurthi", "Gorapalli", "Rampuram", "Suojatanagar"],
        ),
        MandalData(
          mandal: "Anandapuram",
          villages: ["Anandapuram", "Gambheeram", "Vemulavalasa"],
        ),
        MandalData(
          mandal: "Bheemunipatnam",
          villages: ["Bheemunipatnam", "Thotlakonda", "Bheemili Beach Side"],
        ),
        MandalData(
          mandal: "Visakhapatnam Urban",
          villages: ["Kancharapalem", "MVP Colony", "Seethammadhara", "Gopalapatnam"],
        ),
      ],
    ),
    DistrictLocationData(
      district: "Kakinada",
      mandals: [
        MandalData(
          mandal: "Kakinada Urban",
          villages: ["Kakinada Town", "Ramanayyapeta", "Jagannaickpur"],
        ),
        MandalData(
          mandal: "Pithapuram",
          villages: ["Pithapuram", "Gollaprolu", "Chebrolu"],
        ),
        MandalData(
          mandal: "Peddapuram",
          villages: ["Peddapuram", "Samalkota", "G.Ragampeta"],
        ),
      ],
    ),
    DistrictLocationData(
      district: "Vizianagaram",
      mandals: [
        MandalData(
          mandal: "Vizianagaram",
          villages: ["Vizianagaram Town", "Gajularega", "Kothavalasa"],
        ),
        MandalData(
          mandal: "Srikakulam / Rajam",
          villages: ["Rajam", "Palakonda", "Amadalavalasa"],
        ),
      ],
    ),
    DistrictLocationData(
      district: "East Godavari",
      mandals: [
        MandalData(
          mandal: "Rajahmundry",
          villages: ["Rajahmundry City", "Morampudi", "Hukumpeta"],
        ),
        MandalData(
          mandal: "Anaparthi",
          villages: ["Anaparthi", "Biccavolu", "Pedapudi"],
        ),
      ],
    ),
    DistrictLocationData(
      district: "West Godavari / Eluru",
      mandals: [
        MandalData(
          mandal: "Eluru",
          villages: ["Eluru Town", "Tangellamudi", "Sanivarapupeta"],
        ),
        MandalData(
          mandal: "Bhimavaram",
          villages: ["Bhimavaram Town", "Tadepalligudem", "Tanuku"],
        ),
      ],
    ),
    DistrictLocationData(
      district: "NTR / Krishna",
      mandals: [
        MandalData(
          mandal: "Vijayawada",
          villages: ["Vijayawada Central", "Patamata", "Gunadala", "Gannavaram"],
        ),
      ],
    ),
    DistrictLocationData(
      district: "Guntur",
      mandals: [
        MandalData(
          mandal: "Guntur Urban",
          villages: ["Guntur City", "Amaravati", "Mangalagiri"],
        ),
      ],
    ),
  ];

  static int _alphaCompare(String a, String b) =>
      a.toLowerCase().compareTo(b.toLowerCase());

  static List<String> getDistricts() {
    return list.map((d) => d.district).toList()..sort(_alphaCompare);
  }

  static List<String> getMandals(String district) {
    final dist = list.firstWhere(
      (d) => d.district.toLowerCase() == district.toLowerCase(),
      orElse: () => const DistrictLocationData(district: '', mandals: []),
    );
    return dist.mandals.map((m) => m.mandal).toList()..sort(_alphaCompare);
  }

  static List<String> getVillages(String district, String mandal) {
    return getVillagesFrom(list, district, mandal);
  }

  static List<String> getMandalsFrom(List<DistrictLocationData> source, String district) {
    final dist = source.firstWhere(
      (d) => d.district.toLowerCase() == district.toLowerCase(),
      orElse: () => const DistrictLocationData(district: '', mandals: []),
    );
    return dist.mandals.map((m) => m.mandal).toList()..sort(_alphaCompare);
  }

  static List<String> getVillagesFrom(List<DistrictLocationData> source, String district, String mandal) {
    final dist = source.firstWhere(
      (d) => d.district.toLowerCase() == district.toLowerCase(),
      orElse: () => const DistrictLocationData(district: '', mandals: []),
    );
    final man = dist.mandals.firstWhere(
      (m) => m.mandal.toLowerCase() == mandal.toLowerCase(),
      orElse: () => const MandalData(mandal: '', villages: []),
    );
    return List<String>.from(man.villages)..sort(_alphaCompare);
  }

  static List<DistrictLocationData> getMergedLocations(List<Map<String, dynamic>> customLocations) {
    final Map<String, Map<String, List<String>>> merged = {};

    for (final d in list) {
      merged[d.district] = {};
      for (final m in d.mandals) {
        merged[d.district]![m.mandal] = List<String>.from(m.villages);
      }
    }

    for (final c in customLocations) {
      final distName = (c['district']?.toString() ?? '').trim();
      final mandalName = (c['mandal']?.toString() ?? '').trim();
      final villageName = (c['village']?.toString() ?? '').trim();
      if (distName.isEmpty) continue;

      String? existingDistKey;
      for (final k in merged.keys) {
        if (k.toLowerCase() == distName.toLowerCase()) {
          existingDistKey = k;
          break;
        }
      }
      final distKey = existingDistKey ?? distName;
      merged.putIfAbsent(distKey, () => {});

      if (mandalName.isNotEmpty) {
        String? existingMandalKey;
        for (final k in merged[distKey]!.keys) {
          if (k.toLowerCase() == mandalName.toLowerCase()) {
            existingMandalKey = k;
            break;
          }
        }
        final mandalKey = existingMandalKey ?? mandalName;
        merged[distKey]!.putIfAbsent(mandalKey, () => []);

        if (villageName.isNotEmpty &&
            !merged[distKey]![mandalKey]!.any((v) => v.toLowerCase() == villageName.toLowerCase())) {
          merged[distKey]![mandalKey]!.add(villageName);
        }
      }
    }

    return _sortedTree(merged);
  }

  static List<DistrictLocationData> _sortedTree(Map<String, Map<String, List<String>>> tree) {
    final sortedDistricts = tree.entries.toList()
      ..sort((a, b) => _alphaCompare(a.key, b.key));
    return sortedDistricts.map((de) {
      final sortedMandals = de.value.entries.toList()
        ..sort((a, b) => _alphaCompare(a.key, b.key));
      return DistrictLocationData(
        district: de.key,
        mandals: sortedMandals.map((me) {
          final sortedVillages = List<String>.from(me.value)..sort(_alphaCompare);
          return MandalData(mandal: me.key, villages: sortedVillages);
        }).toList(),
      );
    }).toList();
  }

  static List<DistrictLocationData> buildFromDocs(List<Map<String, dynamic>> customLocations) {
    final Map<String, Map<String, List<String>>> tree = {};

    for (final c in customLocations) {
      final distName = (c['district']?.toString() ?? '').trim();
      final mandalName = (c['mandal']?.toString() ?? '').trim();
      final villageName = (c['village']?.toString() ?? '').trim();
      if (distName.isEmpty) continue;

      String? existingDistKey;
      for (final k in tree.keys) {
        if (k.toLowerCase() == distName.toLowerCase()) {
          existingDistKey = k;
          break;
        }
      }
      final distKey = existingDistKey ?? distName;
      tree.putIfAbsent(distKey, () => {});

      if (mandalName.isNotEmpty) {
        String? existingMandalKey;
        for (final k in tree[distKey]!.keys) {
          if (k.toLowerCase() == mandalName.toLowerCase()) {
            existingMandalKey = k;
            break;
          }
        }
        final mandalKey = existingMandalKey ?? mandalName;
        tree[distKey]!.putIfAbsent(mandalKey, () => []);

        if (villageName.isNotEmpty &&
            !tree[distKey]![mandalKey]!.any((v) => v.toLowerCase() == villageName.toLowerCase())) {
          tree[distKey]![mandalKey]!.add(villageName);
        }
      }
    }

    return _sortedTree(tree);
  }
}
