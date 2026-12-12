path = "src/App.tsx"
with open(path, "r") as f:
    lines = f.readlines()

for i, l in enumerate(lines):
    if 'id="btn-audio-critique"' in l:
        idx = i + 2
        lines[idx] = "                       className={`px-6 py-2 rounded-full text-xs font-black uppercase tracking-widest transition-all flex items-center gap-2 ${\n"
        lines[idx+1] = "                         audioMode === 'critique' \n"
        lines[idx+2] = "                           ? (theme === 'coldest' ? 'bg-sky-500 text-white shadow-md' : theme === 'chef-mode' ? 'bg-orange-500 text-white shadow-md' : theme === 'crazy-bird' ? 'bg-red-500 text-white shadow-md' : 'bg-emerald-500 text-white shadow-md')\n"
        lines[idx+3] = "                           : (theme === 'coldest' ? 'text-slate-600 hover:text-slate-900' : 'text-white/60 hover:text-white')\n"
        lines[idx+4] = "                       }`}\n"
        del lines[idx+5 : idx+10]
        break

with open(path, "w") as f:
    f.writelines(lines)
print("fix3 completed successfully")
