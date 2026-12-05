import org.objectweb.asm.ClassReader;
import org.objectweb.asm.ClassWriter;
import org.objectweb.asm.Opcodes;
import org.objectweb.asm.tree.*;

import java.io.*;
import java.util.List;

/**
 * microemu Launcher.class 补丁：让 getSelectedMidletEntry() 在 menuList==null
 * （自动启动、没有 GUI 选择时）返回 midletEntries 的第一个条目，
 * 配合 PatchAutoStart（initMIDlet(true)）实现全自动启动 MIDlet。
 *
 * 原字节码开头：
 *   ALOAD_0; GETFIELD menuList; IFNONNULL 7; ACONST_NULL; ARETURN; ...
 * 补丁后：
 *   ALOAD_0; GETFIELD menuList; IFNONNULL 7; GETSTATIC midletEntries; ICONST_0;
 *   INVOKEVIRTUAL Vector.elementAt; CHECKCAST MIDletEntry; ARETURN; ...
 *
 * 用法: java -cp .:asm3.jar:asm-tree-3.3.1.jar PatchLauncherSelect <in.class> <out.class>
 */
public class PatchLauncherSelect {
    public static void main(String[] args) throws Exception {
        byte[] in = readAll(args[0]);
        ClassNode cn = new ClassNode();
        new ClassReader(in).accept(cn, 0);

        int patched = 0;
        for (MethodNode m : (List<MethodNode>) cn.methods) {
            if (!"getSelectedMidletEntry".equals(m.name)) continue;
            InsnList ins = m.instructions;
            // 定位: ALOAD_0, GETFIELD menuList, IFNONNULL label, ACONST_NULL, ARETURN
            AbstractInsnNode n = ins.getFirst();
            while (n != null && n.getOpcode() != Opcodes.IFNULL) n = n.getNext();
            if (!(n instanceof JumpInsnNode)) continue;
            // ifnull 的 target label 后面就是 null 分支：ACONST_NULL; ARETURN
            AbstractInsnNode ac = ((JumpInsnNode) n).label;
            while (ac != null && (ac instanceof LabelNode || ac instanceof LineNumberNode || ac.getType() == AbstractInsnNode.FRAME)) ac = ac.getNext();
            AbstractInsnNode ar = ac == null ? null : ac.getNext();
            while (ar != null && (ar instanceof LabelNode || ar instanceof LineNumberNode || ar.getType() == AbstractInsnNode.FRAME)) ar = ar.getNext();
            if (ac == null || ac.getOpcode() != Opcodes.ACONST_NULL || ar == null || ar.getOpcode() != Opcodes.ARETURN) {
                System.err.println("未匹配预期字节码: " + ac + " / " + ar);
                continue;
            }
            InsnList rep = new InsnList();
            rep.add(new FieldInsnNode(Opcodes.GETSTATIC, "org/microemu/app/launcher/Launcher", "midletEntries", "Ljava/util/Vector;"));
            rep.add(new InsnNode(Opcodes.ICONST_0));
            rep.add(new MethodInsnNode(Opcodes.INVOKEVIRTUAL, "java/util/Vector", "elementAt", "(I)Ljava/lang/Object;"));
            rep.add(new TypeInsnNode(Opcodes.CHECKCAST, "org/microemu/MIDletEntry"));
            rep.add(new InsnNode(Opcodes.ARETURN));
            ins.insert(ar, rep);   // 在 ARETURN 前插入新序列，原 ACONST_NULL;ARETURN 变成死代码无害
            patched++;
        }
        System.out.println("patched: " + patched);
        if (patched == 0) throw new RuntimeException("未找到 getSelectedMidletEntry 的 null 分支");
        ClassWriter cw = new ClassWriter(ClassWriter.COMPUTE_MAXS);
        cn.accept(cw);
        try (FileOutputStream out = new FileOutputStream(args[1])) {
            out.write(cw.toByteArray());
        }
        System.out.println("written: " + args[1]);
    }

    static byte[] readAll(String path) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        try (FileInputStream in = new FileInputStream(path)) {
            byte[] tmp = new byte[8192];
            int n;
            while ((n = in.read(tmp)) > 0) buf.write(tmp, 0, n);
        }
        return buf.toByteArray();
    }
}
