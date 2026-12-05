import org.objectweb.asm.ClassReader;
import org.objectweb.asm.ClassWriter;
import org.objectweb.asm.tree.*;

import java.io.*;
import java.util.List;

/**
 * 把 bi.run() 里吞异常的 catch 处理器（pop）替换为
 * DUP; INVOKEVIRTUAL Throwable.printStackTrace; POP —— 让闪退原因打到控制台。
 *
 * 用法: java -cp .:asm3.jar PatchBiCatch <in.class> <out.class>
 */
public class PatchBiCatch {
    public static void main(String[] args) throws Exception {
        byte[] in = readAll(args[0]);
        ClassNode cn = new ClassNode();
        new ClassReader(in).accept(cn, 0);

        MethodNode run = null;
        for (MethodNode m : (List<MethodNode>) cn.methods) {
            if (m.name.equals("run")) { run = m; break; }
        }
        if (run == null) throw new RuntimeException("bi.run() 不存在");
        if (run.tryCatchBlocks == null || run.tryCatchBlocks.isEmpty())
            throw new RuntimeException("run() 没有异常表");

        // 找主循环的 catch：类型 java/lang/Exception，且 handler 第一条指令是 POP
        int patched = 0;
        for (TryCatchBlockNode tcb : (List<TryCatchBlockNode>) run.tryCatchBlocks) {
            System.out.println("tcb: type=" + tcb.type + " handler-insn=" + firstRealInsn(tcb.handler));
            if (!"java/lang/Exception".equals(tcb.type)) continue;
            AbstractInsnNode h = firstRealInsn(tcb.handler);
            if (h != null && h.getOpcode() == org.objectweb.asm.Opcodes.POP) {
                InsnList patch = new InsnList();
                patch.add(new InsnNode(org.objectweb.asm.Opcodes.DUP));
                patch.add(new MethodInsnNode(
                    org.objectweb.asm.Opcodes.INVOKEVIRTUAL,
                    "java/lang/Throwable", "printStackTrace", "()V"));
                patch.add(new InsnNode(org.objectweb.asm.Opcodes.POP));
                run.instructions.insert(h, patch);
                run.instructions.remove(h);
                patched++;
            }
        }
        System.out.println("patched handlers: " + patched);
        if (patched == 0) throw new RuntimeException("没有找到可补丁的 pop 处理器");

        ClassWriter cw = new ClassWriter(ClassWriter.COMPUTE_MAXS);
        cn.accept(cw);
        try (FileOutputStream out = new FileOutputStream(args[1])) {
            out.write(cw.toByteArray());
        }
        System.out.println("written: " + args[1]);
    }

    static AbstractInsnNode firstRealInsn(LabelNode label) {
        AbstractInsnNode n = label;
        // 跳过 LabelNode 与 FrameNode（ClassReader 生成的伪指令）
        while (n != null && (n instanceof LabelNode || n.getType() == org.objectweb.asm.tree.AbstractInsnNode.FRAME)) n = n.getNext();
        return n;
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
