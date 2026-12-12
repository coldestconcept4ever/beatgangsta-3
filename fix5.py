path = "src/App.tsx"
with open(path, "r") as f:
    lines = f.readlines()

# 1. Remove misplaced lines around 5292
for i, l in enumerate(lines):
    if "if (!user?.email) {" in l and "setError" in lines[i+1]:
        # check if lines[i+2] is the className snippet
        if i+2 < len(lines) and "className={`flex items-center" in lines[i+2]:
            del lines[i+2:i+9]
            print("Removed misplaced snippet around line 5292")
            break

# 2. Fix lines around 9690 for push reaper sync button
for i, l in enumerate(lines):
    if "onClick={() => handlePushReaperSync(critiques[0])}" in l:
        # lines[i+2] is className
        lines[i+2] = "                                 className={`flex items-center justify-center gap-2 rounded-full px-6 py-2.5 font-black text-[10px] uppercase tracking-widest transition-all ${\n"
        lines[i+3] = "                                   isPushingReaperSync\n"
        lines[i+4] = "                                     ? 'bg-slate-400 text-white cursor-not-allowed'\n"
        lines[i+5] = "                                     : theme === 'coldest' ? 'bg-sky-600 text-white hover:bg-sky-500 shadow-lg shadow-sky-500/20 active:scale-95' :\n"
        lines[i+6] = "                                       theme === 'chef-mode' ? 'bg-orange-600 text-white hover:bg-orange-500 shadow-lg shadow-orange-500/20 active:scale-95' :\n"
        lines[i+7] = "                                       theme === 'crazy-bird' ? 'bg-red-600 text-white hover:bg-red-500 shadow-lg shadow-red-500/20 active:scale-95' :\n"
        lines[i+8] = "                                       'bg-emerald-600 text-white hover:bg-emerald-500 shadow-lg shadow-emerald-500/20 active:scale-95'\n"
        lines[i+9] = "                                 }`}\n"
        del lines[i+10 : i+14]
        print("Fixed push reaper sync button className")
        break

with open(path, "w") as f:
    f.writelines(lines)
print("fix5 completed successfully")
