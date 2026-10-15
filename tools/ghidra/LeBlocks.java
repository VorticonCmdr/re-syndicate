// Turn a raw flattened LE image (tools/le-flatten.js) into one memory block per
// object. Args: "<imageBase> <name>:<start>:<size>:<rwx> ..." (hex numbers).
// Bytes outside every object are removed, so analysis cannot wander into gaps.
import ghidra.app.script.GhidraScript;
import ghidra.program.model.address.Address;
import ghidra.program.model.mem.Memory;
import ghidra.program.model.mem.MemoryBlock;
import java.util.*;
public class LeBlocks extends GhidraScript {
  public void run() throws Exception {
    String[] a = getScriptArgs();
    if (a.length == 1) a = a[0].trim().split("\\s+");
    Memory m = currentProgram.getMemory();
    long base = Long.decode(a[0]);
    currentProgram.setImageBase(toAddr(base), true);
    List<long[]> objects = new ArrayList<>();
    List<String> names = new ArrayList<>(), perms = new ArrayList<>();
    TreeSet<Long> cuts = new TreeSet<>();
    for (int i = 1; i < a.length; i++) {
      String[] p = a[i].split(":");
      long s = Long.decode(p[1]), e = s + Long.decode(p[2]);
      objects.add(new long[] {s, e});
      names.add(p[0]);
      perms.add(p[3]);
      cuts.add(s);
      cuts.add(e);
    }
    for (long c : cuts) {
      Address at = toAddr(c);
      MemoryBlock b = m.getBlock(at);
      if (b != null && !b.getStart().equals(at)) m.split(b, at);
    }
    for (MemoryBlock b : m.getBlocks()) {
      long s = b.getStart().getOffset();
      int found = -1;
      for (int i = 0; i < objects.size(); i++)
        if (objects.get(i)[0] <= s && s < objects.get(i)[1]) found = i;
      if (found < 0) {
        m.removeBlock(b, monitor);
        continue;
      }
      b.setName(names.get(found));
      String p = perms.get(found);
      b.setPermissions(p.contains("r"), p.contains("w"), p.contains("x"));
    }
    for (MemoryBlock b : m.getBlocks())
      println(b.getName() + " " + b.getStart() + "-" + b.getEnd() + " " + (b.isRead() ? "r" : "-") + (b.isWrite() ? "w" : "-") + (b.isExecute() ? "x" : "-"));
  }
}
