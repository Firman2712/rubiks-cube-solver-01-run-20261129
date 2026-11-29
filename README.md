# Rubik's Cube Solver

Solver kubus Rubik 3x3x3 berbasis pencarian IDA* dengan tabel pruning
(Kociemba-style). Dibaca dari 54 huruf facelet, menghasilkan urutan
langkah (move) yang menyelesaikan kubus.

## Struktur

- `main.ts` — entrypoint: baca input, bangun tabel sekali, selesaikan 10 kubus, tulis output.
- `cube.js` — representasi state kubie + parsing facelet + nama move.
- `tables.js` — pembangunan tabel pruning (sekali di awal).
- `search.js` — pencarian IDA* dengan batas node per kubus.

## Cara jalan

```bash
node main.ts
```

Tidak ada dependensi eksternal dan tidak ada langkah build: `main.ts`
ditulis dengan sintaks JavaScript polos (tanpa anotasi TypeScript) sehingga
Node 22 menjalankannya langsung via type stripping. `package.json`
(`"type": "module"`) memastikan file `.js` dimuat sebagai ESM.

## Format input

`/input/i001` … `/input/i010`, masing-masing berisi `cube.txt`:
satu baris 54 huruf facelet, urutan Kociemba U, R, F, D, L, B
(9 huruf per sisi, huruf = warna sisi: `U R F D L B`).

## Format output

`/output/<id>/solution.txt` untuk tiap id: satu baris berisi langkah-langkah
dipisah spasi, misal `R U R' U'`. Kubus yang sudah solved menghasilkan
file kosong. Semua 10 file selalu ditulis, sekalipun satu kubus bermasalah
(error dicetak ke stderr, proses tidak crash).

## Batasan

- Anggaran pencarian per kubus: `NODE_BUDGET_PER_CUBE = 2000000` node
  (konstanta di atas `main.ts`, mudah disetel).
- Deterministik: tidak ada jam, `Math.random`, atau pembacaan env.
- Solver menjamin solusi valid untuk setiap kubus yang valid; input
  facelet yang tidak valid dicatat sebagai error dan menghasilkan
  output kosong untuk id tersebut.
