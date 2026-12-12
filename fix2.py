path = "src/App.tsx"
with open(path, "r") as f:
    lines = f.readlines()

for i, l in enumerate(lines):
    if "audioMode === '\''critique'\''" in l and i > 9570 and i < 9590:
        if i + 1 < len(lines) and "audioMode === '\''critique'\''" in lines[i+1]:
            del lines[i+1]
            print(f"Removed duplicate line at {i+1}")

with open(path, "w") as f:
    f.writelines(lines)
print("fix2 completed")
