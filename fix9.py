path = "src/App.tsx"
with open(path, "r") as f:
    lines = f.readlines()

for i, l in enumerate(lines):
    if "dawType === 'REAPER'" in l or "dawType === 'Reaper'" in l:
        lines[i] = "                     {(dawType === 'REAPER' || dawType === 'Reaper') && (\n"
        lines[i+1] = "                         <div className=\"flex flex-col gap-3\">\n"
        lines[i+2] = "                           {critiques.length > 0 && (\n"
        lines[i+3] = "                             <div className=\"flex flex-col gap-2\">\n"
        lines[i+4] = "                               <button\n"
        lines[i+5] = "                                 onClick={() => handlePushReaperSync(critiques[0])}\n"
        lines[i+6] = "                                 disabled={isPushingReaperSync}\n"
        lines[i+7] = "                                 className={`flex items-center justify-center gap-2 rounded-full px-6 py-2.5 font-black text-[10px] uppercase tracking-widest transition-all ${\n"
        lines[i+8] = "                                   isPushingReaperSync\n"
        lines[i+9] = "                                     ? 'bg-slate-400 text-white cursor-not-allowed'\n"
        lines[i+10] = "                                     : theme === 'coldest' ? 'bg-sky-600 text-white hover:bg-sky-500 shadow-lg shadow-sky-500/20 active:scale-95' :\n"
        lines[i+11] = "                                       theme === 'chef-mode' ? 'bg-orange-600 text-white hover:bg-orange-500 shadow-lg shadow-orange-500/20 active:scale-95' :\n"
        lines[i+12] = "                                       theme === 'crazy-bird' ? 'bg-red-600 text-white hover:bg-red-500 shadow-lg shadow-red-500/20 active:scale-95' :\n"
        lines[i+13] = "                                       'bg-emerald-600 text-white hover:bg-emerald-500 shadow-lg shadow-emerald-500/20 active:scale-95'\n"
        lines[i+14] = "                                 }`}\n"
        break

with open(path, "w") as f:
    f.writelines(lines)
print("fix9 completed by index")
