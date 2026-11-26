#!/usr/bin/env python3
"""Publish answer-free puzzle JSON; save the private key row outside this repository."""
import argparse
import csv
import json
import re
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
PUBLIC_KEYS = {'weekId', 'title', 'rows', 'cols', 'layout', 'clues', 'schemaVersion'}


def prepare(master):
    week = master.get('weekId', '')
    if not re.fullmatch(r'[A-Za-z0-9_-]{1,64}', week):
        raise ValueError('Invalid weekId')
    layout = master.get('layout')
    if not isinstance(layout, list) or not layout or not all(isinstance(x, str) for x in layout):
        raise ValueError('Missing completed layout')
    rows, cols = len(layout), len(layout[0])
    if not cols or not all(len(x) == cols and re.fullmatch(r'[A-Z#]+', x) for x in layout):
        raise ValueError('Private master must contain the completed answer grid')
    if master.get('rows', rows) != rows or master.get('cols', cols) != cols:
        raise ValueError('Grid dimensions do not match')
    solution = ''.join(layout)
    if not re.search('[A-Z]', solution):
        raise ValueError('Grid has no answer letters')
    for key in ('solution', 'solutionString'):
        if key in master and master[key] != solution:
            raise ValueError('Answer key differs from completed layout')
    clues = master.get('clues', {})
    if not all(isinstance(clues.get(direction), dict) and clues[direction] for direction in ('across', 'down')):
        raise ValueError('Add final across and down clues before publishing')
    starts, number = {}, 0
    for r in range(rows):
        for c in range(cols):
            if layout[r][c] == '#':
                continue
            across = (c == 0 or layout[r][c-1] == '#') and c+1 < cols and layout[r][c+1] != '#'
            down = (r == 0 or layout[r-1][c] == '#') and r+1 < rows and layout[r+1][c] != '#'
            if across or down:
                number += 1
            for direction, active, dr, dc in [('across', across, 0, 1), ('down', down, 1, 0)]:
                if active:
                    rr, cc, answer = r, c, ''
                    while rr < rows and cc < cols and layout[rr][cc] != '#':
                        answer += layout[rr][cc]; rr += dr; cc += dc
                    starts[(direction, number)] = answer
    for (direction, number), answer in starts.items():
        suffix = 'A' if direction == 'across' else 'D'
        clue = str(clues[direction].get(str(number)+suffix, clues[direction].get(str(number), ''))).strip()
        if not clue or re.sub(r'[^A-Z]', '', clue.upper()) == answer:
            raise ValueError(f'Finalize clue {number}{suffix}; it is missing or still contains its answer')
    public = {'weekId': week, 'title': master.get('title', week), 'rows': rows, 'cols': cols,
              'layout': [re.sub('[A-Z]', '.', x) for x in layout], 'clues': clues, 'schemaVersion': 2}
    private_row = [week, master.get('title', week), rows, cols, json.dumps(layout), solution, '']
    return public, private_row


def check_public(root=REPO):
    errors = []
    for path in (root/'puzzles').glob('*.json'):
        if path.name == 'index.json':
            continue
        data = json.loads(path.read_text())
        layout = data.get('layout', [])
        if data.get('weekId') != path.stem:
            errors.append(str(path.relative_to(root)) + ': weekId must match filename and Weeks row')
        if set(data) - PUBLIC_KEYS or not layout or not all(isinstance(x, str) and re.fullmatch(r'[.#]+', x) for x in layout):
            errors.append(str(path.relative_to(root)) + ': public puzzle contains answers or unapproved fields')
    # These old closed puzzles were deliberately public before the migration.
    for path in (root/'solutions').glob('*'):
        if path.is_file() and path.name not in {'2026-W46.png', '2026-W47.png', '2026-W48.png', 'README.md'}:
            errors.append(str(path.relative_to(root)) + ': publish solutions through the deadline-gated server')
    if errors:
        raise ValueError('\n'.join(errors))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('master', type=Path, nargs='?')
    parser.add_argument('--private-dir', type=Path)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    if args.check:
        check_public(); print('Public puzzle files contain no answer keys.'); return
    if not args.master or not args.private_dir:
        parser.error('Supply the private master JSON and --private-dir outside the repository')
    for path in (args.master.resolve(), args.private_dir.resolve()):
        if path == REPO or REPO in path.parents:
            parser.error('Keep the private master and private output outside the public repository')
    master = json.loads(args.master.read_text())
    public, row = prepare(master)
    args.private_dir.mkdir(parents=True, exist_ok=True)
    target = args.private_dir/(row[0]+'.sheet-row.tsv')
    with target.open('w', newline='') as handle:
        csv.writer(handle, delimiter='\t').writerow(row)
    output = REPO/'puzzles'/(row[0]+'.json')
    output.write_text(json.dumps(public, indent=2, ensure_ascii=False)+'\n')
    print(f'Public puzzle: {output}\nPrivate import row: {target}\nPaste the TSV row into Puzzles columns A:G before opening the competition.')


if __name__ == '__main__':
    main()
